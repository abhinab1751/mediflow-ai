"""Turns a doctor's short notes into a draft prescription and test order.

One AI request sorts the notes, and fixed rules check and read them. Nothing is saved, signed or
sent here. The doctor checks the draft and signs it on the usual pages.
"""

import logging
import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.doctor_notes.reading import build_draft
from agents.doctor_notes.sorting import PROMPT_VERSION, UnusableAnswer, build_prompt, parse_answer
from backend.app.models import IntakeRecord, Lab, User
from backend.app.services.accounts import audit
from backend.app.services.llm_gateway import GatewayError, LLMGateway
from backend.app.services.prescription_service import access_problem, not_seen
from backend.app.services.profile_service import DESK_NO_AI

logger = logging.getLogger(__name__)


def draft_from_notes(factory: sessionmaker[Session], gateway: LLMGateway, doctor: User,
                     intake_id: uuid.UUID, notes: str) -> dict:
    # Consent and Call in come first: without them the notes must not go to the AI service.
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        if not problem and (waiting := not_seen(session, intake)):
            problem = (409, waiting)
        if not problem and intake.entered_by:
            problem = DESK_NO_AI
        clinic_tests = [test["name"] for lab in session.scalars(
            select(Lab).where(Lab.active.is_(True)).order_by(Lab.name)) for test in lab.tests]
        audit(session, doctor.id, "notes.draft", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)

    # The database is not held open during the slow AI call. Only the notes are sent.
    raw = gateway.complete(build_prompt(notes))
    try:
        answer = parse_answer(raw)
    except UnusableAnswer:
        logger.warning("notes draft: unusable answer, prompt=%s", PROMPT_VERSION)
        raise GatewayError("unusable", "The AI's answer could not be used. Try again, or fill in "
                           "the page yourself.") from None
    return build_draft(notes, answer, clinic_tests)
