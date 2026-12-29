"""The hospital's beds: visitors see only free or taken, and reception gives the beds."""

import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.app.main import app
from backend.app.models import Admission, AuditEvent, BedStay
from backend.app.services import bed_service
from backend.tests.test_appointments import patient, set_hours
from backend.tests.test_reception import DESK, NOBODY, PROFILE, add, find
from backend.tests.tokens import auth

client = TestClient(app)


def doctor_id():
    set_hours()
    return client.get("/reception/doctors", headers=DESK).json()[0]["doctor_id"]


def admit(patient_id, bed="G1", doctor=None):
    return client.post("/reception/beds/admit", headers=DESK, json={
        "patient_id": patient_id, "doctor_id": doctor or doctor_id(), "bed": bed})


def board():
    return {row["bed"]: row for row in client.get("/reception/beds", headers=DESK).json()}


def step(admission_id, name, **data):
    return client.post(f"/reception/admissions/{admission_id}/{name}", headers=DESK,
                       json=data or None)


def ready(bed):
    return client.post(f"/reception/beds/{bed}/ready", headers=DESK)


def seen():
    """What a visitor without an account sees."""
    return client.get("/public/beds").json()


def in_bed(bed="G1", **changes):
    admit(add(**changes).json()["id"], bed)
    return board()[bed]["stay"]["admission_id"]


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/reception/beds"), ("POST", "/reception/beds/admit"),
    ("POST", f"/reception/admissions/{NOBODY}/move"),
    ("POST", f"/reception/admissions/{NOBODY}/discharge"), ("POST", "/reception/beds/G1/ready")])
def test_only_reception_can_see_the_board_or_change_a_bed(method, path):
    assert client.request(method, path).status_code == 401
    for role in ("patient", "clinician", "admin"):
        assert client.request(method, path, headers=auth("sam", (role,))).status_code == 403


def test_every_bed_of_the_catalog_starts_free():
    beds = seen()
    assert len(beds) == sum(ward["beds"] for ward in bed_service.WARDS) == len(bed_service.BEDS)
    assert set(beds.values()) == {"free"}
    codes = [ward["code"] for ward in bed_service.WARDS]
    assert len(set(codes)) == len(codes)


def test_visitors_never_see_who_is_in_a_bed():
    in_bed("G4")
    reply = client.get("/public/beds")
    assert reply.json()["G4"] == "taken"
    assert set(reply.json().values()) == {"free", "taken"}
    for secret in ("Asha", "98765", "Sen", board()["G4"]["stay"]["admission_id"],
                   board()["G4"]["stay"]["admitted_at"][:10]):
        assert secret not in reply.text


def test_reception_sees_the_name_and_the_doctor_but_nothing_medical():
    headers = patient()
    client.put("/profile", json=PROFILE, headers=headers)
    reply = admit(find("ravi").json()[0]["id"], "C2")
    row = next(row for row in reply.json() if row["bed"] == "C2")
    assert (row["stay"]["patient"], row["stay"]["phone"], row["stay"]["doctor"]) == (
        "Ravi Roy", "091234 56789", "Dr A Sen")
    assert "penicillin" not in json.dumps(reply.json()) and "1990" not in json.dumps(reply.json())


def test_from_the_first_bed_to_going_home(db):
    admission_id = in_bed("G1")
    assert step(admission_id, "move", bed="S2").status_code == 200
    assert (seen()["G1"], seen()["S2"]) == ("cleaning", "taken")
    assert step(admission_id, "discharge").status_code == 200
    assert (seen()["G1"], seen()["S2"]) == ("cleaning", "cleaning")
    assert board()["S2"]["stay"] is None
    assert ready("G1").status_code == ready("S2").status_code == 200
    assert set(seen().values()) == {"free"}
    with db() as session:  # the stay is kept, for the discharge papers
        admission = session.scalars(select(Admission)).one()
        assert admission.discharged_at and admission.discharged_by == admission.admitted_by
        assert session.scalars(select(BedStay.bed).order_by(BedStay.id)).all() == ["G1", "S2"]


def test_a_bed_is_given_only_when_it_is_free_and_clean():
    admission_id = in_bed("G1")
    mina = add(full_name="Mina Das").json()["id"]
    assert admit(mina, "G1").status_code == 409
    step(admission_id, "discharge")
    assert admit(mina, "G1").status_code == 409  # not cleaned yet
    ready("G1")
    assert admit(mina, "G1").status_code == 200


def test_a_patient_cannot_move_into_a_bed_that_is_not_free():
    admission_id = in_bed("G1")
    in_bed("G2", full_name="Mina Das")
    assert step(admission_id, "move", bed="G2").status_code == 409
    assert (board()["G1"]["stay"]["patient"], board()["G2"]["stay"]["patient"]) == (
        "Asha Das", "Mina Das")


def test_a_patient_has_only_one_bed():
    patient_id = add().json()["id"]
    admit(patient_id, "G1")
    again = admit(patient_id, "G2")
    assert again.status_code == 409 and "already in bed G1" in again.json()["detail"]
    assert seen()["G2"] == "free"


def test_a_second_click_changes_nothing():
    admission_id = in_bed("G1")
    assert step(admission_id, "move", bed="G1").status_code == 200
    assert seen()["G1"] == "taken"
    for _ in (1, 2):
        assert step(admission_id, "discharge").status_code == 200
    for _ in (1, 2):
        assert ready("G1").status_code == 200
    assert step(admission_id, "move", bed="G2").status_code == 404


def test_a_bed_with_a_patient_cannot_be_marked_clean():
    in_bed("G1")
    assert ready("G1").status_code == 409
    assert seen()["G1"] == "taken"


def test_what_does_not_exist_is_refused():
    patient_id, doctor = add().json()["id"], doctor_id()
    assert admit(patient_id, "Z9", doctor).status_code == 404
    assert admit(NOBODY, "G1", doctor).status_code == 404
    assert admit(patient_id, "G1", patient_id).status_code == 404  # not a doctor
    assert ready("Z9").status_code == step(NOBODY, "discharge").status_code == 404
    assert step(in_bed("G1"), "move", bed="Z9").status_code == 404


def test_without_consent_no_bed_and_no_name():
    headers = patient()
    client.put("/profile", json=PROFILE, headers=headers)
    patient_id = find("ravi").json()[0]["id"]
    client.post("/consent", json={"granted": False}, headers=headers)
    assert admit(patient_id).status_code == 409
    client.post("/consent", json={"granted": True}, headers=headers)
    assert admit(patient_id).status_code == 200
    client.post("/consent", json={"granted": False}, headers=headers)
    row = board()["G1"]
    assert (row["status"], row["stay"]["patient"], row["stay"]["phone"]) == ("taken", None, None)
    assert step(row["stay"]["admission_id"], "discharge").status_code == 200


def test_the_database_itself_refuses_two_patients_in_one_bed(db, monkeypatch):
    in_bed("G1")
    mina = add(full_name="Mina Das").json()["id"]
    # As if both receptionists had looked at the same moment and both saw a free bed.
    monkeypatch.setattr(bed_service, "_bed_problem", lambda session, bed: None)
    assert admit(mina, "G1").status_code == 409
    assert board()["G1"]["stay"]["patient"] == "Asha Das"
    with db() as session:
        first = session.scalars(select(Admission)).one()
        session.add(Admission(patient_id=first.patient_id, doctor_id=first.doctor_id,
                              admitted_at=first.admitted_at, admitted_by=first.admitted_by))
        with pytest.raises(IntegrityError):
            session.flush()


def test_who_changed_a_bed_is_written_down(db):
    admission_id = in_bed("G1")
    step(admission_id, "move", bed="G2")
    step(admission_id, "discharge")
    ready("G2")
    with db() as session:
        actions = set(session.scalars(select(AuditEvent.action)))
    assert {"beds.admit", "beds.move", "beds.discharge", "beds.ready", "beds.board"} <= actions
