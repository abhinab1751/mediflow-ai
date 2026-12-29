import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.report_summary.agent import build_report_prompt, extract_deterministic_summary
from backend.app.api.reports import optional_gateway
from backend.app.core.config import Settings
from backend.app.main import app
from backend.app.models import AuditEvent
from backend.app.services.llm_gateway import LLMGateway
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


# --- AI summaries, consent and uploads ---


class FakeGateway:
    model = "test/model"

    def __init__(self, overview="The document lists a hemoglobin result."):
        self.overview, self.prompts = overview, []

    def complete(self, prompt):
        self.prompts.append(prompt)
        return json.dumps({"overview": self.overview})


@pytest.fixture
def use_gateway():
    def install(gateway):
        app.dependency_overrides[optional_gateway] = lambda: gateway
        return gateway
    return install


def _analyze(headers, raw_text="Hemoglobin: 10.2 g/dL (Low)"):
    return client.post("/reports/analyze", json={"title": "Blood panel", "raw_text": raw_text},
                       headers=headers)


def test_report_prompt_reaches_the_provider_as_separate_messages():
    calls = []

    def create(**kwargs):
        calls.append(kwargs)
        message = SimpleNamespace(content='{"overview": "ok"}')
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])

    fake = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    settings = Settings(_env_file=None, openrouter_api_key="k", openrouter_model="m")
    gateway = LLMGateway(settings, clients={"openrouter": fake})
    gateway.complete(build_report_prompt("lab_report", "Blood panel", "Hemoglobin 10.2"))
    gateway.complete("hello")
    assert [m["role"] for m in calls[0]["messages"]] == ["system", "user"]
    assert all(isinstance(m["content"], str) for m in calls[0]["messages"])
    assert calls[1]["messages"] == [{"role": "user", "content": "hello"}]


def test_ai_summary_is_used_unless_it_sounds_like_medical_advice(use_gateway):
    patient = _consenting_patient("patient_ai")
    use_gateway(FakeGateway())
    assert _analyze(patient).json()["summary_source"] == "llm"
    use_gateway(FakeGateway("This is consistent with anemia. You should take iron."))
    assert _analyze(patient).json()["summary_source"] == "deterministic_fallback"


def test_report_text_is_not_sent_to_the_ai_without_consent(use_gateway, db):
    gateway = use_gateway(FakeGateway())
    assert _analyze(auth("patient_no_consent")).status_code == 403
    assert gateway.prompts == []
    with db() as session:
        event = session.scalars(select(AuditEvent).where(AuditEvent.action == "report.analyze")).one()
        assert event.outcome == "denied"


def test_refused_report_access_is_audited(db):
    report_id = _analyze(_consenting_patient("patient_owner")).json()["report_id"]
    other = _consenting_patient("patient_snoop")
    assert client.get(f"/reports/{report_id}/file", headers=other).status_code == 404
    assert client.post(f"/reports/{report_id}/confirm", json={}, headers=other).status_code == 404
    with db() as session:
        denied = session.scalars(select(AuditEvent).where(AuditEvent.outcome == "denied")).all()
        assert "report.confirm" in {event.action for event in denied}


def test_urgent_wording_anywhere_in_a_long_report_is_flagged():
    body = _analyze(_consenting_patient("patient_long"), "Normal line. " * 200 + "chest pain").json()
    assert body["safety_flags"] == ["chest_pain"]


def test_only_whole_words_are_flagged_as_abnormal():
    summary = extract_deterministic_summary(
        "lab_report", "t", "Follow up in two weeks\nHIV: non-reactive\nVitamin D: Low")
    assert summary.flagged_values == ["Vitamin D: Low"]


def test_damaged_pdf_is_a_clear_error():
    res = client.post("/reports/extract", headers=_consenting_patient("patient_pdf"),
                      files={"file": ("scan.pdf", b"not a pdf", "application/pdf")})
    assert res.status_code == 422
    assert "could not be read" in res.json()["detail"]


def test_uploaded_file_name_and_type_are_handled_safely():
    patient = _consenting_patient("patient_name")
    report_id = _analyze(patient).json()["report_id"]
    url = f"/reports/{report_id}/file"
    upload = {"file": ("रिपोर्ट.txt", b"<script>1</script>", "text/html")}
    assert client.post(url, files=upload, headers=patient).status_code == 200
    res = client.get(url, headers=patient)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/plain")

    client.post(f"/reports/{report_id}/confirm", json={}, headers=patient)
    assert client.post(url, files=upload, headers=patient).status_code == 409
