import base64
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.safety.medicines import check_medicines
from backend.app.main import app
from backend.app.models import AuditEvent, Prescription
from backend.tests.test_workflow import doctor, submit

client = TestClient(app)
SIGNATURE = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\nmade-up").decode()
DETAILS = {"full_name": "Dr A Sen", "qualification": "MBBS, MD", "registration_number": "TEST-1234",
           "council": "West Bengal Medical Council", "clinic_name": "Demo Clinic",
           "clinic_address": "1 Test Road, Kolkata", "signature": SIGNATURE}
MEDICINE = {"name": "Cetirizine", "form": "tablet", "strength": "10 mg", "dose": "1 tablet",
            "frequency": "night", "days": 5, "quantity": "5 tablets"}


def medicine(name, **changes):
    return MEDICINE | {"name": name} | changes


def body(*medicines, **changes):
    return {"patient_name": "Asha Test", "patient_address": "2 Test Lane, Kolkata",
            "sex": "female", "no_allergies": True,
            "medicines": list(medicines) or [MEDICINE]} | changes


def seen(name="patient_a", doc="doc_a", **changes):
    """A patient whom the doctor has called in, and a doctor who saved their details."""
    headers, intake_id = submit(name, **changes)
    client.get("/review/today", headers=doctor(doc))
    client.post(f"/review/today/{intake_id}/call", headers=doctor(doc))
    client.put("/review/prescriber", json=DETAILS, headers=doctor(doc))
    return headers, intake_id


def check(intake_id, data):
    return client.post(f"/review/intakes/{intake_id}/prescription/check", json=data,
                       headers=doctor())


def sign(intake_id, data, doc="doc_a", accepted=(), prescription_id=None):
    return client.post(
        f"/review/intakes/{intake_id}/prescription/sign", headers=doctor(doc),
        json=data | {"accepted": list(accepted),
                     "prescription_id": prescription_id or str(uuid.uuid4())})


def mine(headers):
    return client.get("/prescriptions", headers=headers).json()


def messages(*medicines, allergies="", age=30, pregnancy="no", current=()):
    return [w["message"] for w in check_medicines(
        list(medicines), allergies=allergies, age_years=age, pregnancy_status=pregnancy,
        current=list(current))["warnings"]]


def test_the_patient_gets_everything_a_prescription_must_show():
    headers, intake_id = seen()
    assert sign(intake_id, body(diagnosis="Allergic rash", follow_up_days=7)).status_code == 200
    (page,) = mine(headers)
    assert page["doctor"] == DETAILS
    assert page["patient"] == {"name": "Asha Test", "address": "2 Test Lane, Kolkata",
                               "age_years": 30, "sex": "female"}
    assert page["medicines"][0]["quantity"] == "5 tablets" and page["signed_day"]
    assert page["number"].startswith("RX-") and not page["cancelled"]


def test_a_double_click_signs_only_once(db):
    _, intake_id = seen()
    same = str(uuid.uuid4())
    first = sign(intake_id, body(), prescription_id=same).json()
    assert sign(intake_id, body(), prescription_id=same).json() == first
    with db() as session:
        assert len(session.scalars(select(Prescription)).all()) == 1
    assert sign(intake_id, body(), "doc_b", prescription_id=same).status_code == 404


def test_only_a_patient_the_doctor_has_called_in():
    _, intake_id = submit()
    client.put("/review/prescriber", json=DETAILS, headers=doctor())
    reply = sign(intake_id, body())
    assert reply.status_code == 409 and "Call in" in reply.json()["detail"]


def test_a_registration_number_and_signature_come_first():
    _, intake_id = seen()
    reply = sign(intake_id, body(), "doc_b")
    assert reply.status_code == 409 and "registration number" in reply.json()["detail"]
    for change in ({"registration_number": " "}, {"signature": "data:image/png;base64,AAAA"},
                   {"signature": "data:image/svg+xml;base64,AAAA"}):
        assert client.put("/review/prescriber", json=DETAILS | change,
                          headers=doctor("doc_b")).status_code == 422


def test_warnings_must_be_read_before_signing(db):
    _, intake_id = seen()
    data = body(medicine("Amoxicillin"), no_allergies=False, allergies="penicillin")
    (warning,) = check(intake_id, data).json()["warnings"]
    assert "AMOXICILLIN" in warning["message"] and "penicillin" in warning["message"]
    assert sign(intake_id, data).status_code == 409
    assert sign(intake_id, data, accepted=[warning["id"]]).status_code == 200
    with db() as session:
        assert session.scalars(select(Prescription)).one().warnings == [warning]


def test_an_accepted_warning_does_not_cover_a_changed_prescription():
    _, intake_id = seen()
    data = body(medicine("Amoxicillin"), no_allergies=False, allergies="penicillin")
    accepted = [w["id"] for w in check(intake_id, data).json()["warnings"]]
    data["medicines"].append(medicine("Ampicillin"))
    assert sign(intake_id, data, accepted=accepted).status_code == 409


def test_controlled_medicines_are_never_signed_here():
    _, intake_id = seen()
    data = body(medicine("Morphine"))
    assert check(intake_id, data).json()["blocked"]
    assert sign(intake_id, data).status_code == 409


@pytest.mark.parametrize("change", [
    {"no_allergies": False}, {"allergies": "penicillin"}, {"medicines": []},
    {"patient_address": ""}, {"medicines": [medicine("X" * 81)]},
    {"medicines": [medicine("Cetirizine", days=0)]},
    {"medicines": [medicine("Cetirizine", quantity=" ")]},
    {"medicines": [medicine("Paracetamol", frequency="needed")]},
    {"medicines": [medicine("Cetirizine\nMorphine")]}])
def test_incomplete_prescriptions_are_refused(change):
    _, intake_id = seen()
    assert sign(intake_id, body() | change).status_code == 422


def test_pregnancy_and_age_come_from_the_form():
    _, intake_id = seen(pregnancy_status="pregnant")
    (warning,) = check(intake_id, body(medicine("Ibuprofen"))).json()["warnings"]
    assert warning["kind"] == "pregnancy"
    _, child = seen("patient_b", age_years=9)
    (warning,) = check(child, body(medicine("Aspirin"))).json()["warnings"]
    assert warning["kind"] == "age"


@pytest.mark.parametrize("names, words", [
    (["Ibuprofen", "Diclofenac"], "same kind of painkiller"),
    (["Warfarin", "Aspirin"], "serious bleeding"),
    (["Sildenafil", "Isosorbide mononitrate"], "blood pressure"),
    (["Paracetamol", "Tramadol + Paracetamol"], "both contain paracetamol"),
    (["Cetirizine", "cetirizine "], "written twice")])
def test_medicines_that_do_not_go_together(names, words):
    (message,) = messages(*[medicine(name) for name in names])
    assert words in message


def test_other_rules():
    assert messages(medicine("Cetirizine"), medicine("Paracetamol")) == []
    assert "WEEK" in messages(medicine("Methotrexate"))[0]
    assert messages(medicine("Methotrexate", frequency="weekly")) == []
    assert messages(medicine("Cetirizine"), allergies="cetirizine")  # any named medicine
    assert messages(medicine("Cloxacillin", brand="x"), allergies="Allergic to Amoxicillin")
    assert messages(medicine("Cough mix", brand="Brufen"), allergies="ibuprofen")
    assert messages(medicine("Dolomite"), medicine("Paracetamol")) == []  # not "dolo"


def test_medicines_from_an_earlier_prescription_count(db):
    _, intake_id = seen()
    page = sign(intake_id, body(medicine("Ibuprofen", days=5))).json()
    data = body(medicine("Diclofenac"))
    (warning,) = check(intake_id, data).json()["warnings"]
    assert "earlier prescription" in warning["message"]
    with db.begin() as session:
        session.scalars(select(Prescription)).one().signed_at -= timedelta(days=6)
    assert check(intake_id, data).json()["warnings"] == []  # that course has ended
    with db.begin() as session:
        session.scalars(select(Prescription)).one().signed_at += timedelta(days=6)
    client.post(f"/review/prescriptions/{page['id']}/cancel", json={"reason": "wrong medicine"},
                headers=doctor())
    assert check(intake_id, data).json()["warnings"] == []


def test_cancelling_tells_the_patient_and_keeps_the_page():
    headers, intake_id = seen()
    page = sign(intake_id, body()).json()
    path = f"/review/prescriptions/{page['id']}/cancel"
    assert client.post(path, json={"reason": "wrong dose"}, headers=doctor("doc_b")).status_code == 404
    assert client.post(path, json={"reason": ""}, headers=doctor()).status_code == 422
    assert client.post(path, json={"reason": "wrong dose"}, headers=doctor()).status_code == 200
    client.post(path, json={"reason": "second reason"}, headers=doctor())
    (row,) = mine(headers)
    assert row["cancelled"] and row["cancel_reason"] == "wrong dose" and row["medicines"]


def test_new_details_never_change_a_signed_page():
    headers, intake_id = seen()
    sign(intake_id, body())
    client.put("/review/prescriber", json=DETAILS | {"full_name": "Dr Z"}, headers=doctor())
    assert mine(headers)[0]["doctor"]["full_name"] == "Dr A Sen"


def test_the_start_page_remembers_the_patient():
    _, intake_id = seen()
    path = f"/review/intakes/{intake_id}/prescription"
    first = client.get(path, headers=doctor()).json()
    assert first["last"] is None and first["not_seen"] is None
    assert first["prescriber"]["registration_number"] == "TEST-1234"
    sign(intake_id, body())
    again = client.get(path, headers=doctor("doc_b")).json()
    assert again["last"]["address"] == "2 Test Lane, Kolkata" and again["prescriber"] is None
    assert len(again["prescriptions"]) == 1 and not again["prescriptions"][0]["mine"]


def test_withdrawn_consent_stops_the_doctor_but_not_the_patient():
    headers, intake_id = seen()
    sign(intake_id, body())
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.get(f"/review/intakes/{intake_id}/prescription", headers=doctor()).status_code == 409
    assert sign(intake_id, body()).status_code == 409
    assert len(mine(headers)) == 1


def test_who_can_see_and_write():
    headers, intake_id = seen()
    sign(intake_id, body())
    other, _ = submit("patient_b")
    assert mine(other) == []
    assert client.put("/review/prescriber", json=DETAILS, headers=headers).status_code == 403
    assert client.get(f"/review/intakes/{intake_id}/prescription", headers=headers).status_code == 403
    assert client.get("/prescriptions", headers=doctor()).status_code == 403
    assert client.get("/prescriptions").status_code == 401
    assert client.get(f"/review/intakes/{uuid.uuid4()}/prescription", headers=doctor()).status_code == 404


def test_every_step_is_logged(db):
    _, intake_id = seen()
    client.get(f"/review/intakes/{intake_id}/prescription", headers=doctor())
    check(intake_id, body())
    sign(intake_id, body())
    with db() as session:
        actions = {event.action for event in session.scalars(select(AuditEvent))}
    assert {"prescriber.save", "prescription.open", "prescription.check",
            "prescription.sign"} <= actions
