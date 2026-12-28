"""The video room of an appointment: who may enter, and how the two browsers find each other.

Picture and sound go straight from one browser to the other, encrypted. The server never gets
them and records nothing. It only passes the short notes that the browsers need to connect.
"""

import base64
import hashlib
import hmac
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.core.config import get_settings
from backend.app.models import Appointment, DoctorHours, User, VideoCall, VideoSignal
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import HERE, as_utc, clock, video_open
from backend.app.services.appointment_service import NOT_FOUND, progress_of
from backend.app.services.visit_service import move

RELAY_PASS = timedelta(hours=4)  # longer than any visit
KEEP_SIGNALS = timedelta(days=1)  # those that nobody read, for example after a crash
OTHER = {"doctor": "patient", "patient": "doctor"}
CLOSED = (409, "The video room of this appointment is not open. It opens 15 minutes before the "
               "appointment and closes when the visit is done.")


def _side(row: Appointment | None, user: User) -> str | None:
    if row is None or not row.video:
        return None
    if user.role == "clinician" and row.doctor_id == user.id:
        return "doctor"
    return "patient" if user.role == "patient" and row.patient_id == user.id else None


def _ice_servers(entry: uuid.UUID) -> list[dict]:
    """How browsers find a way to each other. On one computer they need no help."""
    settings, servers = get_settings(), []
    if settings.video_stun_url:
        servers.append({"urls": settings.video_stun_url})
    secret = settings.video_turn_secret.get_secret_value()
    if settings.video_turn_url and secret:
        # The relay (coturn with use-auth-secret) accepts this name and password until the time in it.
        name = f"{int((datetime.now(timezone.utc) + RELAY_PASS).timestamp())}:{entry}"
        password = hmac.new(secret.encode(), name.encode(), hashlib.sha1).digest()
        servers.append({"urls": settings.video_turn_url, "username": name,
                        "credential": base64.b64encode(password).decode()})
    return servers


def _is_here(call: VideoCall, side: str) -> bool:
    seen = getattr(call, f"{side}_seen_at")
    return bool(getattr(call, f"{side}_entry") and seen
                and as_utc(seen) > datetime.now(timezone.utc) - HERE)


def join(factory: sessionmaker[Session], user: User, appointment_id: uuid.UUID) -> dict:
    problem, intake_id = None, None
    now, entry = datetime.now(timezone.utc), uuid.uuid4()
    with factory.begin() as session:
        # Two first entries at the same moment wait for each other here.
        row = session.scalar(select(Appointment).where(Appointment.id == appointment_id)
                             .with_for_update())
        side = _side(row, user)
        if side is None:
            problem = NOT_FOUND
        elif not has_consent(session, row.patient_id):
            problem = (403, "Consent is required. You can give it under Privacy & consent."
                       ) if side == "patient" else (
                409, "The patient has withdrawn consent, so this visit cannot be opened.")
        else:
            state = progress_of(session, [row])[row.id]
            intake_id = state["intake_id"]
            if not video_open(row, state["status"]):
                problem = CLOSED
        if not problem:
            call = session.get(VideoCall, appointment_id)
            if call is None:
                call = VideoCall(appointment_id=appointment_id)
                session.add(call)
                session.flush()
            # Notes for the page that this one replaces, and old ones of any visit.
            old = getattr(call, f"{side}_entry")
            session.execute(delete(VideoSignal).where(
                (VideoSignal.created_at < now - KEEP_SIGNALS)
                | (VideoSignal.appointment_id == appointment_id) & (VideoSignal.to_entry == old)))
            setattr(call, f"{side}_entry", entry)
            setattr(call, f"{side}_seen_at", now)
            result = {
                "entry": str(entry),
                "ice_servers": _ice_servers(entry),
                "doctor": session.get(DoctorHours, row.doctor_id).display_name,
                "patient": session.get(User, row.patient_id).name,
                "time": clock(row.starts_at),
                "reason": row.reason,
                "intake_id": intake_id,
            }
        audit(session, user.id, "video.join", appointment_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    if side == "doctor" and intake_id:
        try:
            move(factory, user, uuid.UUID(intake_id), "call")  # under Today's patients
        except HTTPException:
            pass  # another doctor called this patient already, which does not stop the call
    return result


def sync(factory: sessionmaker[Session], user: User, appointment_id: uuid.UUID, entry: uuid.UUID,
         after: int, signals: list[dict]) -> dict:
    """The page asks every few seconds: is the other one here, and are there notes for me?

    state: open, ended (the doctor ended it, or the visit is closed) or replaced (a newer page of
    the same person is in the room).
    """
    with factory.begin() as session:
        row = session.get(Appointment, appointment_id)
        side = _side(row, user)
        call = session.scalar(select(VideoCall).where(VideoCall.appointment_id == appointment_id)
                              .with_for_update()) if side else None
        if call is None:
            raise HTTPException(*NOT_FOUND)
        mine = getattr(call, f"{side}_entry")
        if mine != entry:
            return {"state": "replaced" if mine else "ended", "other": None, "signals": []}
        if not (has_consent(session, row.patient_id)
                and video_open(row, progress_of(session, [row])[row.id]["status"])):
            _close(session, call)
            return {"state": "ended", "other": None, "signals": []}
        setattr(call, f"{side}_seen_at", datetime.now(timezone.utc))
        other = getattr(call, f"{OTHER[side]}_entry")
        # A note for a page that is gone would only confuse the next one.
        for signal in signals:
            if signal["to"] == other:
                session.add(VideoSignal(appointment_id=appointment_id, to_entry=other, content={
                    "call": str(signal["call"]), "kind": signal["kind"], "data": signal["data"]}))
        session.execute(delete(VideoSignal).where(
            VideoSignal.appointment_id == appointment_id, VideoSignal.to_entry == entry,
            VideoSignal.id <= after))
        waiting = session.scalars(select(VideoSignal).where(
            VideoSignal.appointment_id == appointment_id, VideoSignal.to_entry == entry)
            .order_by(VideoSignal.id)).all()
        return {"state": "open",
                "other": str(other) if _is_here(call, OTHER[side]) else None,
                "signals": [{"id": signal.id, **signal.content} for signal in waiting]}


def leave(factory: sessionmaker[Session], user: User, appointment_id: uuid.UUID,
          entry: uuid.UUID, end: bool) -> dict:
    """The patient or doctor leaves. With end, a doctor ends the call for both."""
    with factory.begin() as session:
        side = _side(session.get(Appointment, appointment_id), user)
        call = session.scalar(select(VideoCall).where(VideoCall.appointment_id == appointment_id)
                              .with_for_update()) if side else None
        if call is None:
            raise HTTPException(*NOT_FOUND)
        if getattr(call, f"{side}_entry") == entry:  # not when a newer page took its place
            if end and side == "doctor":
                _close(session, call)
            else:
                setattr(call, f"{side}_entry", None)
                session.execute(delete(VideoSignal).where(VideoSignal.to_entry == entry))
            audit(session, user.id, "video.end" if end and side == "doctor" else "video.leave",
                  appointment_id)
    return {"left": True}


def _close(session: Session, call: VideoCall) -> None:
    call.doctor_entry = call.patient_entry = None
    session.execute(delete(VideoSignal).where(VideoSignal.appointment_id == call.appointment_id))
