import base64
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.core.config import Settings
from backend.app.main import app
from backend.app.models import AuditEvent, User
from backend.app.services.profile_service import age_on, listed
from backend.tests.test_appointments import HOURS
from backend.tests.test_prescriptions import DETAILS, body, medicine, seen, sign
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)
PHOTO = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff made-up").decode()
PROFILE = {"full_name": "Asha Test", "date_of_birth": "1996-01-15", "sex": "female",
           "address": "2 Test Lane, Kolkata", "phone": "+91 90000 00000",
           "allergies": "penicillin", "medicines": "Warfarin 5 mg\nMetformin"}


def save(headers, **changes):
    return client.put("/profile", json=PROFILE | changes, headers=headers)


def prescription_page(intake_id):
    return client.get(f"/review/intakes/{intake_id}/prescription", headers=doctor()).json()


def check(intake_id, *medicines, **changes):
    reply = client.post(f"/review/intakes/{intake_id}/prescription/check", headers=doctor(),
                        json=body(*medicines, **changes))
    return [warning["message"] for warning in reply.json()["warnings"]]


def test_a_profile_is_empty_until_the_patient_saves_it():
    headers, _ = seen()
    assert client.get("/profile", headers=headers).json() is None
    saved = save(headers)
    assert saved.status_code == 200
    assert client.get("/profile", headers=headers).json() == saved.json()
    assert saved.json()["age_years"] == age_on(date.today(), date(1996, 1, 15))


def test_saving_needs_consent(db):
    assert save(auth("patient_new")).status_code == 403
    with db() as session:
        assert session.scalar(select(AuditEvent).where(
            AuditEvent.action == "profile.save", AuditEvent.outcome == "denied"))


def test_nobody_else_can_use_the_profile_page():
    seen()
    assert client.get("/profile", headers=doctor()).status_code == 403
    assert client.get("/profile").status_code == 401
    assert client.get("/review/prescriber", headers=auth("patient_a")).status_code == 403


@pytest.mark.parametrize("change", [
    {"full_name": "A"}, {"date_of_birth": "2999-01-01"}, {"date_of_birth": "1800-01-01"},
    {"sex": ""}, {"phone": "call me"}, {"blood_group": "C"}, {"no_allergies": True},
    {"role": "clinician"},
])
def test_wrong_details_are_refused(change):
    headers, _ = seen()
    assert save(headers, **change).status_code == 422


def test_the_word_none_is_not_an_allergy():
    headers, _ = seen()
    saved = save(headers, allergies="None.").json()
    assert saved["allergies"] == "" and saved["no_allergies"]


def test_the_doctor_sees_the_profile_only_with_consent():
    headers, intake_id = seen()
    save(headers)
    brief = client.get(f"/review/today/{intake_id}/brief", headers=doctor()).json()
    tests = client.get(f"/review/intakes/{intake_id}/tests", headers=doctor()).json()
    for page in (brief, tests, prescription_page(intake_id)):
        assert page["profile"]["address"] == PROFILE["address"]
        assert page["patient"] == "Asha Test"  # the name replaces the user name
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.get(f"/review/today/{intake_id}/brief", headers=doctor()).status_code == 409
    assert "profile" not in prescription_page(intake_id)


def test_saved_allergies_warn_even_when_the_doctor_ticks_none():
    headers, intake_id = seen()
    save(headers)
    ticked, medicine_warning = check(intake_id, medicine("Amoxicillin"))
    assert "You ticked no known allergies" in ticked and "penicillin" in ticked
    assert medicine_warning.startswith("AMOXICILLIN")
    assert sign(intake_id, body(medicine("Amoxicillin"))).status_code == 409
    # What the doctor typed counts as well, and nothing is said twice.
    (warning,) = check(intake_id, medicine("Amoxicillin"), no_allergies=False,
                       allergies="Penicillin")
    assert '"Penicillin"' in warning


def test_medicines_in_the_profile_are_checked_too():
    headers, intake_id = seen()
    save(headers, allergies="", no_allergies=True)
    (warning,) = check(intake_id, medicine("Ibuprofen"))
    assert "WARFARIN 5 MG (from the patient's profile)" in warning


def test_the_doctors_profile_shows_when_booking_but_the_photo_is_not_printed():
    headers, intake_id = seen()
    client.put("/review/schedule/hours", json=HOURS, headers=doctor())
    extra = {"speciality": "Dermatologist", "languages": "English, Hindi", "photo": PHOTO}
    assert client.put("/review/prescriber", json=DETAILS | extra,
                      headers=doctor()).json() == DETAILS | extra
    assert client.get("/review/prescriber", headers=doctor()).json() == DETAILS | extra
    (shown,) = client.get("/doctors", headers=headers).json()
    assert shown["name"] == "Dr A Sen"
    assert {field: shown[field] for field in extra} == extra
    assert "registration_number" not in shown
    assert sign(intake_id, body()).json()["doctor"] == DETAILS


def test_a_doctors_photo_must_be_a_small_picture():
    for photo in ("https://example.test/me.jpg", "data:image/svg+xml;base64,PHN2Zz4=",
                  PHOTO + "A" * 40_000):
        assert client.put("/review/prescriber", json=DETAILS | {"photo": photo},
                          headers=doctor()).status_code == 422


def test_the_name_comes_from_the_sign_up_and_then_from_the_profile(db):
    def name():
        with db() as session:
            return session.scalar(select(User.name).where(User.username == "patient_a"))

    headers, _ = seen()
    assert name() == "patient_a"
    client.get("/me", headers=auth("patient_a", name="Asha  Google"))
    assert name() == "Asha Google"
    save(headers)
    client.get("/me", headers=auth("patient_a", name="Asha Google"))
    assert name() == "Asha Test"


@pytest.mark.parametrize(("client_id", "secret", "shown"), [
    ("id", "secret", True), ("id", "", False), ("", "", False)])
def test_google_is_offered_only_when_it_is_set_up(monkeypatch, client_id, secret, shown):
    settings = Settings(_env_file=None, google_client_id=client_id, google_client_secret=secret)
    monkeypatch.setattr("backend.app.api.auth.get_settings", lambda: settings)
    reply = client.get("/login/options")
    assert reply.json() == {"google": shown}


def test_small_helpers():
    assert age_on(date(2026, 1, 14), date(1996, 1, 15)) == 29
    assert age_on(date(2026, 1, 15), date(1996, 1, 15)) == 30
    assert listed("Aspirin, Metformin 500 mg;\n\nInsulin") == [
        "Aspirin", "Metformin 500 mg", "Insulin"]
