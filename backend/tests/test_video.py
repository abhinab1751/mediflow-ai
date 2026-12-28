import base64
import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.core.config import get_settings
from backend.app.main import app
from backend.app.models import VideoCall, VideoSignal
from backend.tests.test_appointments import (
    free, last_moment_today, mark, mine, move_to, patient, schedule, set_hours)
from backend.tests.test_reception import DESK, add, day_list, find
from backend.tests.test_workflow import doctor, submit
from backend.tests.tokens import auth

client = TestClient(app)


def book_video(headers, slot=0, video=True):
    doctor_id, times = free(headers=headers)
    return client.post("/appointments", headers=headers, json={
        "doctor_id": doctor_id, "starts_at": times[slot]["starts_at"], "reason": "itchy skin",
        "video": video})


def open_room(db, minutes=5):
    """A video visit of patient_a with doc_a that starts in some minutes."""
    set_hours(video=True)
    headers = patient()
    row = book_video(headers).json()["appointment"]
    move_to(db, datetime.now(timezone.utc) + timedelta(minutes=minutes))
    return row["id"], headers


def join(appointment_id, headers):
    return client.post(f"/video/{appointment_id}/join", headers=headers)


def sync(appointment_id, headers, entry, signals=(), after=0):
    return client.post(f"/video/{appointment_id}/sync", headers=headers, json={
        "entry": entry, "after": after, "signals": list(signals)}).json()


def leave(appointment_id, headers, entry, end=False):
    return client.post(f"/video/{appointment_id}/leave", headers=headers,
                       json={"entry": entry, "end": end})


def note(to, kind="offer", data="hello", call=None):
    return {"to": to, "call": call or str(uuid.uuid4()), "kind": kind, "data": data}


def test_a_video_visit_needs_a_doctor_who_offers_it():
    set_hours()
    headers = patient()
    refused = book_video(headers)
    assert refused.status_code == 409 and "does not offer video" in refused.json()["detail"]
    assert mine(headers) == []
    set_hours(video=True)
    assert client.get("/public/doctors").json()[0]["video"]
    assert book_video(headers).json()["appointment"]["video"]
    assert not book_video(patient("patient_b"), slot=1, video=False).json()["appointment"]["video"]


def test_the_doctor_sees_a_request_for_a_video_visit():
    set_hours(video=True, auto_confirm=False)
    book_video(patient())
    (row,) = schedule()["requests"]
    assert row["video"]


def test_a_new_time_stays_a_video_visit():
    set_hours(video=True)
    headers = patient()
    row = book_video(headers).json()["appointment"]
    move = {"json": {"starts_at": free()[1][1]["starts_at"]}, "headers": headers}
    moved = client.post(f"/appointments/{row['id']}/move", **move).json()
    assert moved["video"] and moved["id"] != row["id"]
    set_hours(video=False)
    move = {"json": {"starts_at": free()[1][2]["starts_at"]}, "headers": headers}
    assert client.post(f"/appointments/{moved['id']}/move", **move).status_code == 409
    assert [r["id"] for r in mine(headers) if r["status"] == "booked"] == [moved["id"]]


def test_reception_books_video_only_for_someone_with_an_account():
    set_hours(video=True)
    patient()
    account, without = find("patient_a").json()[0], add().json()
    doctor_id, times = free()
    for person, status in ((without, 409), (account, 200)):
        reply = client.post("/reception/appointments", headers=DESK, json={
            "patient_id": person["id"], "doctor_id": doctor_id, "starts_at": times[0]["starts_at"],
            "reason": "itchy skin", "via": "phone", "video": True})
        assert reply.status_code == status, reply.text
    assert [row["video"] for row in day_list()["appointments"]] == [True]


@pytest.mark.parametrize("minutes, is_open", [(20, False), (10, True), (-60, True), (-180, False)])
def test_the_room_opens_before_the_visit_and_closes_after_it(db, minutes, is_open):
    appointment_id, headers = open_room(db, minutes)
    reply = join(appointment_id, headers)
    if is_open and mine(headers)[0]["status"] == "past":
        return  # just after midnight, so the visit was yesterday
    assert mine(headers)[0]["can_join"] is is_open
    assert reply.status_code == (200 if is_open else 409)


def test_only_its_own_patient_and_doctor_can_enter(db):
    appointment_id, headers = open_room(db)
    for other in (patient("patient_b"), doctor("doc_b"), DESK, auth("boss", ("admin",))):
        assert join(appointment_id, other).status_code == 404
    assert join(appointment_id, {}).status_code == 401
    assert join(uuid.uuid4(), headers).status_code == 404
    mine_ = join(appointment_id, headers).json()
    # Knowing the entry of someone else is not enough.
    for other in (patient("patient_b"), doctor("doc_b")):
        path = f"/video/{appointment_id}"
        assert client.post(f"{path}/sync", headers=other,
                           json={"entry": mine_["entry"]}).status_code == 404
        assert leave(appointment_id, other, mine_["entry"]).status_code == 404
    assert join(appointment_id, doctor("doc_a")).status_code == 200


def test_a_visit_at_the_clinic_has_no_room(db):
    set_hours(video=True)
    headers = patient()
    row = book_video(headers, video=False).json()["appointment"]
    move_to(db, datetime.now(timezone.utc) + timedelta(minutes=5))
    assert not mine(headers)[0]["can_join"]
    assert join(row["id"], headers).status_code == 404


def test_a_request_that_is_not_accepted_has_no_room(db):
    set_hours(video=True, auto_confirm=False)
    headers = patient()
    row = book_video(headers).json()["appointment"]
    move_to(db, datetime.now(timezone.utc) + timedelta(minutes=5))
    assert join(row["id"], headers).status_code == 409


def test_notes_reach_only_the_other_page_and_are_deleted_when_read(db):
    appointment_id, headers = open_room(db)
    me = join(appointment_id, headers).json()
    assert (me["doctor"], me["reason"], me["ice_servers"]) == ("Dr A Sen", "itchy skin", [])
    assert sync(appointment_id, headers, me["entry"])["other"] is None  # nobody else yet
    doc = join(appointment_id, doctor("doc_a")).json()
    assert doc["patient"] == "patient_a"
    seen = sync(appointment_id, doctor("doc_a"), doc["entry"],
                [note(me["entry"], data="offer 1"), note(str(uuid.uuid4()), data="to nobody")])
    assert (seen["state"], seen["other"], seen["signals"]) == ("open", me["entry"], [])
    got = sync(appointment_id, headers, me["entry"])
    assert [s["data"] for s in got["signals"]] == ["offer 1"]
    # It comes again until the page says that it has read it.
    assert len(sync(appointment_id, headers, me["entry"])["signals"]) == 1
    last = got["signals"][-1]["id"]
    assert sync(appointment_id, headers, me["entry"], after=last)["signals"] == []
    with db() as session:
        assert session.scalars(select(VideoSignal)).all() == []


def test_a_second_page_replaces_the_first(db):
    appointment_id, headers = open_room(db)
    first, second = (join(appointment_id, headers).json()["entry"] for _ in range(2))
    assert sync(appointment_id, headers, first)["state"] == "replaced"
    leave(appointment_id, headers, first)  # the old page closes, the new one stays
    assert sync(appointment_id, headers, second)["state"] == "open"


def test_the_doctor_ends_the_call_for_both_and_the_patient_only_leaves(db):
    appointment_id, headers = open_room(db)
    me = join(appointment_id, headers).json()["entry"]
    doc = join(appointment_id, doctor("doc_a")).json()["entry"]
    leave(appointment_id, headers, me, end=True)  # a patient cannot end it for the doctor
    seen = sync(appointment_id, doctor("doc_a"), doc)
    assert (seen["state"], seen["other"]) == ("open", None)
    me = join(appointment_id, headers).json()["entry"]
    leave(appointment_id, doctor("doc_a"), doc, end=True)
    assert sync(appointment_id, headers, me)["state"] == "ended"


@pytest.mark.parametrize("stop", ["done", "consent"])
def test_the_call_ends_when_the_visit_is_done_or_consent_ends(db, stop):
    appointment_id, headers = open_room(db, minutes=-1)
    me = join(appointment_id, headers).json()["entry"]
    if stop == "done":
        assert mark(appointment_id, "done").status_code == 200
    else:
        client.post("/consent", json={"granted": False}, headers=headers)
    assert sync(appointment_id, headers, me)["state"] == "ended"
    assert join(appointment_id, headers).status_code == (409 if stop == "done" else 403)


def test_the_doctor_sees_who_is_in_the_room_and_opening_it_calls_the_patient_in(db):
    set_hours(video=True)
    headers = patient()
    appointment_id = book_video(headers).json()["appointment"]["id"]
    move_to(db, min(datetime.now(timezone.utc) + timedelta(minutes=5), last_moment_today()))
    submit("patient_a")

    def today(name="doc_a"):
        return client.get("/review/today", headers=doctor(name)).json()[0]

    booking = today()["appointment"]
    assert (booking["id"], booking["video"], booking["can_join"], booking["in_room"]) == (
        appointment_id, True, True, False)
    assert not today("doc_b")["appointment"]["can_join"]
    me = join(appointment_id, headers).json()["entry"]
    assert today()["appointment"]["in_room"] and today()["status"] == "waiting"
    assert schedule()["appointments"][0]["in_room"]
    assert join(appointment_id, doctor("doc_a")).json()["intake_id"] == today()["intake_id"]
    assert today()["status"] == "with_doctor" and today()["called_by_me"]
    assert mine(headers)[0]["can_join"]
    with db.begin() as session:  # the page was closed without saying so
        session.scalars(select(VideoCall)).one().patient_seen_at -= timedelta(minutes=1)
    assert not today()["appointment"]["in_room"]
    assert sync(appointment_id, headers, me)["state"] == "open"
    client.post(f"/review/today/{today()['intake_id']}/done", headers=doctor("doc_a"))
    assert sync(appointment_id, headers, me)["state"] == "ended"


def test_notes_have_a_limit(db):
    appointment_id, headers = open_room(db)
    me = join(appointment_id, headers).json()["entry"]
    for signals in ([note(me, data="x" * 30_001)], [note(me)] * 101, [note(me, kind="other")]):
        reply = client.post(f"/video/{appointment_id}/sync", headers=headers,
                            json={"entry": me, "signals": signals})
        assert reply.status_code == 422


def test_the_relay_gets_a_password_that_ends(db, monkeypatch):
    settings = get_settings().model_copy(update={
        "video_stun_url": "stun:turn.test:3478", "video_turn_url": "turn:turn.test:3478",
        "video_turn_secret": type(get_settings().video_turn_secret)("shared")})
    monkeypatch.setattr("backend.app.services.video_service.get_settings", lambda: settings)
    appointment_id, headers = open_room(db)
    stun, turn = join(appointment_id, headers).json()["ice_servers"]
    assert stun == {"urls": "stun:turn.test:3478"}
    until = int(turn["username"].split(":")[0]) - datetime.now(timezone.utc).timestamp()
    assert 0 < until <= 4 * 3600
    expected = hmac.new(b"shared", turn["username"].encode(), hashlib.sha1).digest()
    assert base64.b64decode(turn["credential"]) == expected
