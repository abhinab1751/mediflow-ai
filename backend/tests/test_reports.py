from fastapi.testclient import TestClient

from backend.app.main import app
from backend.tests.tokens import auth

client = TestClient(app)


def _consenting_patient(name="patient_rep"):
    headers = auth(name)
    client.post("/consent", json={"granted": True}, headers=headers)
    return headers


def test_patient_report_confirm_then_clinic_review():
    patient = _consenting_patient()
    doctor = auth("doc_rep", ("clinician",))

    # 1. Analyze -> pending confirmation (hidden from clinic!)
    res = client.post(
        "/reports/analyze",
        json={
            "document_type": "lab_report",
            "title": "Blood panel",
            "raw_text": "Hemoglobin: 10.2 g/dL (Low)\nVitamin D: 17 ng/mL (Low)\nParacetamol 500 mg twice daily",
        },
        headers=patient,
    )
    assert res.status_code == 201
    preview = res.json()
    report_id = preview["report_id"]
    assert preview["status"] == "pending_confirmation"
    assert preview["summary"]["flagged_values"]
    assert preview["summary"]["medications"]
    assert client.get("/review/reports", headers=doctor).json() == []

    # 2. Patient confirms & sends to clinic
    confirmed = client.post(
        f"/reports/{report_id}/confirm",
        json={"patient_note": "Feeling tired since last week."},
        headers=patient,
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "submitted_for_review"

    clinic_list = client.get("/review/reports", headers=doctor).json()
    assert len(clinic_list) == 1
    assert clinic_list[0]["report_id"] == report_id
    assert clinic_list[0]["patient_note"] == "Feeling tired since last week."

    # 3. Clinician reviews report
    decided = client.post(
        f"/review/reports/{report_id}/decide",
        json={"status": "reviewed", "comment": "Follow up in clinic with prior labs."},
        headers=doctor,
    )
    assert decided.status_code == 200
    assert decided.json()["status"] == "reviewed"
    assert decided.json()["reviewed_by"] == "doc_rep"


def test_report_safety_flag_and_access_control():
    patient = _consenting_patient("patient_rep2")
    other = _consenting_patient("patient_other")

    res = client.post(
        "/reports/analyze",
        json={
            "document_type": "discharge_summary",
            "title": "ER note",
            "raw_text": "Presented with chest pain and shortness of breath.",
        },
        headers=patient,
    )
    assert res.status_code == 201
    body = res.json()
    assert body["safety_escalated"] is True
    assert "chest_pain" in body["safety_flags"]

    report_id = body["report_id"]
    assert client.post(f"/reports/{report_id}/confirm", json={}, headers=other).status_code == 404
    assert client.get("/review/reports", headers=patient).status_code == 403


def test_extract_upload_supports_text_and_rejects_bad_types():
    patient = _consenting_patient("patient_ext")
    res = client.post(
        "/reports/extract",
        files={"file": ("note.txt", b"Hemoglobin: 10.5 (Low)\nVitamin D 1000 IU daily", "text/plain")},
        headers=patient,
    )
    assert res.status_code == 200
    assert "Hemoglobin" in res.json()["extracted_text"]
    assert res.json()["kind"] == "text"

    bad = client.post(
        "/reports/extract",
        files={"file": ("malware.exe", b"MZ", "application/octet-stream")},
        headers=patient,
    )
    assert bad.status_code == 400


def test_original_file_is_attached_and_readable_by_clinician_after_confirm():
    patient = _consenting_patient("patient_file")
    other = _consenting_patient("patient_file_other")
    doctor = auth("doc_file", ("clinician",))

    created = client.post(
        "/reports/analyze",
        json={
            "document_type": "prescription",
            "title": "Sample Rx",
            "raw_text": "Paracetamol 500 mg twice daily for 3 days",
        },
        headers=patient,
    ).json()
    report_id = created["report_id"]

    up = client.post(
        f"/reports/{report_id}/file",
        files={"file": ("rx.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        headers=patient,
    )
    assert up.status_code == 200
    assert up.json()["has_file"] is True

    # Before patient confirmation: clinician cannot download, patient can, other patient cannot
    assert client.get(f"/reports/{report_id}/file", headers=doctor).status_code == 404
    assert client.get(f"/reports/{report_id}/file", headers=other).status_code == 404
    assert client.get(f"/reports/{report_id}/file", headers=patient).content == b"\x89PNG\r\n\x1a\nfake"

    # After confirmation: clinician can view/download
    client.post(f"/reports/{report_id}/confirm", json={}, headers=patient)
    dl = client.get(f"/reports/{report_id}/file", headers=doctor)
    assert dl.status_code == 200
    assert dl.headers["content-type"] == "image/png"
    assert dl.content == b"\x89PNG\r\n\x1a\nfake"
