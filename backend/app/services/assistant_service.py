"""The assistant that patients write to.

The order never changes: the fixed safety rules look first and need no AI. Then the AI, or the
fixed words when it does not answer, says what the message is about. Ordinary code offers times and
reminders, and nothing changes until the patient confirms. A health message goes to the doctors.
The assistant never answers it, and no sentence that a patient reads is written by the AI.
"""

import logging
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.patient_replies.agent import UnusableAnswer, build_prompt, parse_reading
from agents.patient_replies.reading import Reading, Wish, read
from agents.patient_replies.times import choose
from agents.safety.ai_check import NOT_RUN_MESSAGE, merge
from agents.safety.rules import check_safety_text
from backend.app.core.config import get_settings
from backend.app.models import (
    IntakeRecord, PatientConcern, Prescription, ReminderSettings, User)
from backend.app.schemas.assistant import MessageIn
from backend.app.services import limits
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day
from backend.app.services.appointment_service import times_to_move
from backend.app.services.lab_service import REMIND_DAYS, to_do
from backend.app.services.llm_gateway import GatewayError, LLMGateway
from backend.app.services.safety_service import FAST_ANSWER, ask_ai_for

logger = logging.getLogger(__name__)
WORKERS = 4
MAX_ATTEMPTS = 2
MOST_SHOWN = 20  # of the patient's own health messages
READ_SHOWN = timedelta(days=7)  # how long doctors still see a message that was read
CONSENT_NEEDED = (403, "Consent is required. You can give it under Privacy & consent.")
_pool = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="assistant")


@lru_cache
def _assistant_gateway() -> LLMGateway:
    # Its own daily limit, so a long chat cannot use up the requests of the safety check.
    settings = get_settings()
    return LLMGateway(settings.model_copy(update={
        "llm_timeout_seconds": settings.assistant_ai_timeout_seconds,
        "llm_max_retries": 0,
        "llm_daily_request_budget": settings.assistant_daily_request_budget,
    }), max_concurrency=WORKERS, request_options=FAST_ANSWER)


def get_assistant_gateway_provider() -> Callable:
    return _assistant_gateway  # looked up late, so a missing AI key can never block a message


def _read_with_ai(gateway_provider: Callable, data: MessageIn, today: date,
                  timeout: float) -> Reading | None:
    """Never raises. None means that the AI gave no usable answer in time."""
    deadline, reason = time.monotonic() + timeout, "error"
    try:
        gateway = gateway_provider()
        prompt = build_prompt(data.text, data.earlier, data.about, today)
        for _ in range(MAX_ATTEMPTS):
            future = _pool.submit(gateway.complete, prompt)
            try:
                answer = future.result(timeout=max(deadline - time.monotonic(), 0))
                return parse_reading(answer, today)
            except UnusableAnswer as exc:
                reason = f"unusable_answer:{exc}"
            except GatewayError as exc:
                reason = exc.category
                if reason != "empty":
                    break
            except FutureTimeout:
                future.cancel()
                reason = "timeout"
                break
    except GatewayError as exc:
        reason = exc.category
    except Exception as exc:
        reason = type(exc).__name__  # the details can contain patient text
    logger.warning("assistant ai did not answer: %s", reason)
    return None


def _understand(gateway_provider: Callable, data: MessageIn, today: date,
                timeout: float, may_use_ai: Callable[[], bool]) -> tuple[Reading, str]:
    """What the message is about, and whether the AI was used, not_used or unavailable."""
    words = read(data.text, today)
    if data.topic:  # the patient pressed a button that says it
        chosen = {data.topic} - {"health"}
        return replace(words, topics=frozenset(chosen),
                       health=words.health or data.topic == "health"), "not_used"
    if words.health:  # the safety check is the better use of the AI, and of the waiting time
        return words, "not_used"
    if may_use_ai() and (reading := _read_with_ai(gateway_provider, data, today, timeout)):
        return reading, "used"
    if not words.topics and data.about and words.wish != Wish():
        words = replace(words, topics=frozenset({data.about}))  # "Friday?" after an offer
    return words, "unavailable"


def _save_concern(factory: sessionmaker[Session], patient: User, text: str,
                  rules: dict) -> uuid.UUID:
    with factory.begin() as session:
        row = PatientConcern(id=uuid.uuid4(), patient_id=patient.id, text=text,
                             flags=rules["flags"], urgent=rules["escalate"])
        session.add(row)
        audit(session, patient.id, "assistant.concern", row.id,
              "urgent" if row.urgent else "ok")
        return row.id


def _second_check(factory: sessionmaker[Session], gateway_provider: Callable, timeout: float,
                  concern_id: uuid.UUID, text: str, rules: dict,
                  patient_id: uuid.UUID) -> tuple[dict, str]:
    """The doctors already have the message, so a slow AI cannot hold it up."""
    outcome = ask_ai_for(factory, patient_id, gateway_provider, text, timeout)
    result = merge(rules, outcome["signs"])
    try:
        with factory.begin() as session:
            row = session.get(PatientConcern, concern_id)
            row.flags, row.urgent, row.ai_safety = result["flags"], result["escalate"], outcome
            audit(session, None, "safety.ai_check", concern_id, outcome["status"])
    except Exception as exc:  # the patient must still see the alert
        logger.error("assistant safety result not saved: %s", type(exc).__name__)
    return result, outcome["status"]


def _visit_offers(session: Session, patient: User, wish: Wish) -> list[dict]:
    offers = []
    for row in times_to_move(session, patient):
        as_asked, times = choose(row.pop("days"), wish)
        offers.append({**row, "as_asked": as_asked, "times": times})
    return offers


def _test_offers(session: Session, patient: User, wish: Wish, today: date) -> dict:
    days = {today + timedelta(days=n) for n in (1, 2, 3)}
    if wish.day and today < wish.day <= today + timedelta(days=REMIND_DAYS):
        days.add(wish.day)
    settings = session.get(ReminderSettings, patient.id)
    return {
        "orders": [{**{key: order[key] for key in ("id", "due_day", "late", "remind_day")},
                    "tests": [test["name"] for test in order["tests"]]}
                   for order in to_do(session, patient.id)],
        "days": [day.isoformat() for day in sorted(days)],
        "emails_on": settings is None or settings.tests,
    }


def answer(factory: sessionmaker[Session], patient: User, data: MessageIn,
           assistant_ai: Callable, safety_ai: Callable) -> dict:
    """Facts only. The web page has the sentences, in the patient's language."""
    settings, today = get_settings(), clinic_day()
    rules = check_safety_text(data.text)
    with factory.begin() as session:
        consent = has_consent(session, patient.id)
    reply = {"urgent": rules["escalate"], "message": None, "sent": False, "ai": "not_used",
             "visits": None, "tests": None}
    if rules["escalate"]:
        # Nothing may stand in the way of this answer: not the consent, and not the database.
        try:
            if consent:
                _save_concern(factory, patient, data.text, rules)
                reply["sent"] = True
        except Exception as exc:
            logger.error("urgent message not saved: %s", type(exc).__name__)
        return {**reply, "message": rules["message"]}
    if not consent:
        raise HTTPException(*CONSENT_NEEDED)
    limits.check(factory, patient.id, "message")

    reading, reply["ai"] = _understand(assistant_ai, data, today,
                                       settings.assistant_ai_timeout_seconds,
                                       lambda: limits.may_use_ai(factory, patient.id,
                                                                 "assistant_ai"))
    if reading.health:
        concern_id = _save_concern(factory, patient, data.text, rules)
        reply["sent"] = True
        result, status = _second_check(factory, safety_ai, settings.safety_ai_timeout_seconds,
                                       concern_id, data.text, rules, patient.id)
        if result["escalate"]:  # an appointment for later would be the wrong answer now
            return {**reply, "urgent": True, "message": result["message"]}
        if status == "unavailable":
            reply["message"] = NOT_RUN_MESSAGE
    with factory.begin() as session:
        if "visit" in reading.topics:
            reply["visits"] = _visit_offers(session, patient, reading.wish)
        if "test" in reading.topics:
            reply["tests"] = _test_offers(session, patient, reading.wish, today)
        audit(session, patient.id, "assistant.message", outcome=reply["ai"])
    return reply


def _day(at: datetime | None) -> str | None:
    return clinic_day(as_utc(at)).isoformat() if at else None


def my_concerns(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """The patient's own health messages, newest first, with what a doctor answered."""
    with factory.begin() as session:
        audit(session, patient.id, "assistant.concerns")
        rows = session.scalars(select(PatientConcern).where(
            PatientConcern.patient_id == patient.id)
            .order_by(PatientConcern.created_at.desc()).limit(MOST_SHOWN)).all()
        return [{"id": str(row.id), "text": row.text, "day": _day(row.created_at),
                 "urgent": row.urgent, "read_day": _day(row.read_at),
                 "doctor": session.get(User, row.read_by).name if row.read_by else None,
                 "answer": row.answer} for row in rows]


def _medicines_now(session: Session, patient_id: uuid.UUID) -> list[str]:
    """What doctors here prescribed and the patient may still be taking."""
    now = datetime.now(timezone.utc)
    return [" ".join(part for part in (medicine["name"], medicine["strength"]) if part)
            for row in session.scalars(select(Prescription).where(
                Prescription.patient_id == patient_id, Prescription.cancelled_at.is_(None))
                .order_by(Prescription.signed_at.desc()))
            for medicine in row.content["medicines"]
            if as_utc(row.signed_at) + timedelta(days=medicine["days"]) > now]


def _doctor_view(session: Session, row: PatientConcern, patient: User) -> dict:
    return {
        "id": str(row.id),
        "patient": patient.name,
        "text": row.text,
        "urgent": row.urgent,
        "flags": row.flags,
        # alert, clear or unavailable. not_needed: the fixed rules had already found something.
        "ai_check": (row.ai_safety or {}).get("status", "not_needed" if row.urgent
                                              else "unavailable"),
        "sent_at": as_utc(row.created_at),
        "read_at": as_utc(row.read_at) if row.read_at else None,
        "read_by": session.get(User, row.read_by).name if row.read_by else None,
        "answer": row.answer,
        "medicines": _medicines_now(session, row.patient_id),
        # The newest form, whose brief holds the whole record.
        "intake_id": next((str(found) for found in session.scalars(
            select(IntakeRecord.id).where(IntakeRecord.patient_id == row.patient_id)
            .order_by(IntakeRecord.submitted_at.desc()).limit(1))), None),
    }


def list_concerns(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """For every doctor, because nobody knows who is at work. Urgent and unread ones come first."""
    since = datetime.now(timezone.utc) - READ_SHOWN
    with factory.begin() as session:
        rows = session.execute(
            select(PatientConcern, User).join(User, User.id == PatientConcern.patient_id)
            .where(PatientConcern.read_at.is_(None) | (PatientConcern.read_at >= since))
            .order_by(PatientConcern.created_at)).all()
        audit(session, clinician.id, "concern.list")
        views = [_doctor_view(session, row, patient) for row, patient in rows
                 if has_consent(session, patient.id)]
    unread = [view for view in views if not view["read_at"]]
    read_before = [view for view in views if view["read_at"]]
    return (sorted(unread, key=lambda view: not view["urgent"])
            + sorted(read_before, key=lambda view: view["read_at"], reverse=True))


def mark_read(factory: sessionmaker[Session], clinician: User, concern_id: uuid.UUID,
              text: str) -> dict:
    """The patient sees who read it, and the answer if the doctor wrote one."""
    problem, result = None, None
    with factory.begin() as session:
        row = session.scalar(select(PatientConcern).where(PatientConcern.id == concern_id)
                             .with_for_update())
        if row is None:
            problem = (404, "Not found.")
        elif not has_consent(session, row.patient_id):
            problem = (409, "The patient has withdrawn consent.")
        elif text and row.answer and row.answer != text:
            problem = (409, "This message was already answered.")
        else:
            if row.read_at is None or text and not row.answer:
                row.read_at, row.read_by = datetime.now(timezone.utc), clinician.id
            row.answer = row.answer or text or None
            session.flush()
            result = _doctor_view(session, row, session.get(User, row.patient_id))
        audit(session, clinician.id, "concern.answer" if text else "concern.read", concern_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result
