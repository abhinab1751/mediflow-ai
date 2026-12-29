"""Discharge papers: the agent collects the record of a hospital stay and drafts a text, and a
doctor checks it, completes it and signs.

The AI writes only "what happened in the hospital", from numbered facts without the patient's name,
and fixed checks drop every sentence that does not match them. Tests, medicines and visits on the
papers come straight from the record. The patient sees nothing before a doctor has signed.
"""

import hashlib
import json
import logging
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from agents.discharge.agent import PROMPT_VERSION, build_prompt, parse_answer, write_text
from agents.discharge.facts import build_stay_facts, to_check
from agents.patient_summary.agent import UnusableAnswer
from agents.patient_summary.checks import CHECKS_VERSION
from backend.app.models import (
    Admission, BedStay, DischargeDraft, DischargePaper, DoctorHours, IntakeRecord, PatientProfile,
    Prescriber, StayNote, User)
from backend.app.schemas.discharge import PaperIn
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clock
from backend.app.services.bed_service import BEDS
from backend.app.services.lab_service import orders_of
from backend.app.services.llm_gateway import GatewayError, LLMGateway, answered_by
from backend.app.services.prescription_service import new_number, pages_of, prescriber_details
from backend.app.services.profile_service import age_on, listed
from backend.app.services.record_service import MEDICINE, _facts, _urgent_message
from backend.app.services.report_service import flagged_values, sent_reports

logger = logging.getLogger(__name__)

BEFORE = timedelta(days=7)  # the visit that led to the stay belongs on the papers too
AFTER = timedelta(days=30)  # how long papers can still be written after the patient has left
NOT_FOUND = (404, "Not found.")
NO_CONSENT = (409, "The patient has withdrawn consent, so this stay cannot be opened.")
CHANGED = (409, "The record changed while this page was open. Your text is still here: read the "
                "record again, and then sign.")
ALREADY = (409, "This stay already has signed papers. Cancel them first.")


def _latest(session: Session) -> list[Admission]:
    """The newest stay of each patient who is here, or left not long ago. An older stay is over:
    reception may only have given the bed again after a wrong click."""
    rows = session.scalars(select(Admission).order_by(Admission.admitted_at))
    newest = {row.patient_id: row for row in rows}
    since = datetime.now(timezone.utc) - AFTER
    return [row for row in newest.values()
            if row.discharged_at is None or as_utc(row.discharged_at) > since]


def _day(at: datetime) -> str:
    return clinic_day(as_utc(at)).isoformat()


def _signed(session: Session, admission_id: uuid.UUID) -> DischargePaper | None:
    """The papers that are valid now."""
    return session.scalar(select(DischargePaper).where(
        DischargePaper.admission_id == admission_id, DischargePaper.cancelled_at.is_(None)))


def left_without_papers(session: Session) -> list[Admission]:
    return [row for row in _latest(session)
            if row.discharged_at and _signed(session, row.id) is None]


def list_stays(factory: sessionmaker[Session], doctor: User) -> list[dict]:
    """For every doctor, because nobody knows who is at work. Their own patients come first."""
    with factory.begin() as session:
        audit(session, doctor.id, "stay.list")
        rows = [_stay(session, row, doctor) for row in _latest(session)
                if has_consent(session, row.patient_id)]
    return sorted(rows, key=lambda row: (row["left_day"] is not None, not row["mine"],
                                         row["admitted_day"]))


def _stay(session: Session, row: Admission, doctor: User) -> dict:
    beds = _beds(session, row)
    hours, responsible = session.get(DoctorHours, row.doctor_id), session.get(User, row.doctor_id)
    return {
        "admission_id": str(row.id),
        "patient": session.get(User, row.patient_id).name,
        "doctor": hours.display_name if hours else responsible.name,
        "mine": row.doctor_id == doctor.id,
        "bed": beds[-1]["bed"],
        "ward": beds[-1]["ward"],
        "admitted_day": _day(row.admitted_at),
        "left_day": _day(row.discharged_at) if row.discharged_at else None,
        "signed": _signed(session, row.id) is not None,
    }


def _beds(session: Session, row: Admission) -> list[dict]:
    """The wards, in order. A second bed in the same ward is not a move worth telling."""
    found: list[dict] = []
    for stay in session.scalars(select(BedStay).where(BedStay.admission_id == row.id)
                                .order_by(BedStay.id)):
        ward = BEDS.get(stay.bed, stay.bed)  # a bed that was taken out of the catalog
        if found and found[-1]["ward"] == ward:
            found[-1]["bed"] = stay.bed
        else:
            found.append({"bed": stay.bed, "ward": ward, "day": _day(stay.came_at)})
    return found


def _test_state(order: dict) -> str:
    if order["status"] == "ordered":
        return "open"
    if order["status"] == "result_in":
        return "unread"
    asked = [r["status"] for r in order["results"]][-1:] == ["needs_clarification"]
    return "question" if asked and order["status"] != "complete" else "read"


def _record(session: Session, row: Admission) -> dict:
    """Everything about this stay, from a week before it until now. The caller checks consent."""
    now, since = datetime.now(timezone.utc), as_utc(row.admitted_at) - BEFORE
    since_day, patient_id = clinic_day(since).isoformat(), row.patient_id
    all_pages = pages_of(session, patient_id)
    pages = [page for page in reversed(all_pages) if page["signed_at"] >= since]  # oldest first
    forms = list(session.scalars(
        select(IntakeRecord).where(IntakeRecord.patient_id == patient_id,
                                   IntakeRecord.submitted_at >= since)
        .order_by(IntakeRecord.submitted_at)))
    notes = session.scalars(
        select(StayNote).where(StayNote.admission_id == row.id, StayNote.removed_at.is_(None))
        .order_by(StayNote.created_at))
    flagged = flagged_values(sent_reports(session, patient_id))
    profile, newest = session.get(PatientProfile, patient_id), _newest_form(session, patient_id)
    own = profile.medicines if profile else ((newest and newest.asked) or {}).get("medicines", "")
    current = _facts(session, patient_id)

    def ended(page: dict, medicine: dict) -> bool:
        return page["signed_at"] + timedelta(days=medicine["days"]) <= now

    return {
        "beds": _beds(session, row),
        "forms": [{"day": _day(form.submitted_at), "age_years": form.age_years,
                   "main_concern": form.main_concern, "duration_days": form.duration_days}
                  for form in forms],
        "pregnancy_status": forms[-1].pregnancy_status if forms else None,
        "diagnoses": [{"day": page["signed_day"], "text": page["diagnosis"]}
                      for page in pages if page["diagnosis"] and not page["cancelled"]],
        "notes": [{"id": str(note.id), "day": _day(note.created_at), "text": note.text}
                  for note in notes],
        "tests": [{"names": [test["name"] for test in order["tests"]], "day": order["ordered_day"],
                   "state": _test_state(order),
                   "flagged": [value for result in order["results"]
                               for value in flagged.get(result["report_id"], [])]}
                  for order in reversed(orders_of(session, patient_id))
                  if order["status"] != "cancelled" and order["ordered_day"] >= since_day],
        "ended": [{**{field: m[field] for field in MEDICINE}, "from_day": page["signed_day"]}
                  for page in pages if not page["cancelled"]
                  for m in page["medicines"] if ended(page, m)],
        # Also from before the stay: what still runs is what the patient takes at home.
        "medicines": [{**{field: m[field] for field in MEDICINE}, "from_day": page["signed_day"],
                       "number": page["number"]}
                      for page in reversed(all_pages) if not page["cancelled"]
                      for m in page["medicines"] if not ended(page, m)],
        "cancelled": [{"day": page["signed_day"], "reason": page["cancel_reason"]}
                      for page in pages if page["cancelled"]],
        "own_medicines": listed(own),
        "next_visit": current["next_visit"],
        "follow_up": current["follow_up"],
    }


def _newest_form(session: Session, patient_id: uuid.UUID) -> IntakeRecord | None:
    return session.scalars(select(IntakeRecord).where(IntakeRecord.patient_id == patient_id)
                           .order_by(IntakeRecord.submitted_at.desc()).limit(1)).first()


def _version(record: dict) -> str:
    """Changes with anything that the papers would say."""
    return hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()[:16]


def _no_ai(session: Session, row: Admission) -> str | None:
    if session.get(User, row.patient_id).oidc_subject is None:
        return "no_account"  # their yes at reception does not cover AI
    return "urgent" if _urgent_message(session, row.patient_id) else None


def _prefilled(session: Session, row: Admission, record: dict) -> dict:
    """What the doctor would otherwise type again. Everything can be changed before signing."""
    patient_id = row.patient_id
    profile, form = session.get(PatientProfile, patient_id), _newest_form(session, patient_id)
    pages = [page for page in pages_of(session, patient_id) if not page["cancelled"]]
    last = pages[0] if pages else None
    if profile:
        age = age_on(clinic_day(), profile.date_of_birth)
    else:
        age = form.age_years if form else None
    return {
        "patient_name": last["patient"]["name"] if last else session.get(User, patient_id).name,
        "age_years": age,
        "sex": profile.sex if profile else last["patient"]["sex"] if last else "",
        "allergies": _saved_allergies(session, patient_id) or (last["allergies"] if last else ""),
        "diagnosis": record["diagnoses"][-1]["text"] if record["diagnoses"] else "",
        "advice": last["advice"] if last and last["signed_at"] >= as_utc(row.admitted_at) else "",
    }


def _saved_allergies(session: Session, patient_id: uuid.UUID) -> str:
    """What the patient wrote in the profile or, without an account, told a doctor last."""
    if profile := session.get(PatientProfile, patient_id):
        return profile.allergies
    form = _newest_form(session, patient_id)
    return ((form and form.asked) or {}).get("allergies", "")


def _view(session: Session, row: Admission, doctor: User) -> dict:
    record = _record(session, row)
    version = _version(record)
    form = _newest_form(session, row.patient_id)
    draft = session.scalar(select(DischargeDraft).where(DischargeDraft.admission_id == row.id)
                           .order_by(DischargeDraft.id.desc()).limit(1))
    papers = session.scalars(select(DischargePaper).where(DischargePaper.admission_id == row.id)
                             .order_by(DischargePaper.signed_at.desc())).all()
    authors = {str(note.id): (session.get(User, note.doctor_id).name, note.doctor_id == doctor.id)
               for note in session.scalars(
                   select(StayNote).where(StayNote.admission_id == row.id))}
    return {
        **_stay(session, row, doctor),
        "version": version,
        "record": {**record, "notes": [
            {**note, "doctor": authors[note["id"]][0], "mine": authors[note["id"]][1]}
            for note in record["notes"]]},
        "to_check": to_check(record),
        "no_ai": _no_ai(session, row),
        "draft": {"id": draft.id, "text": draft.text, "without_ai": draft.without_ai,
                  "own_words": len(draft.dropped), "facts": len(draft.facts),
                  "model_id": draft.model_id,
                  "written_at": as_utc(draft.created_at),
                  "outdated": not _is_current(draft, version)} if draft else None,
        "prefilled": _prefilled(session, row, record),
        "has_details": session.get(Prescriber, doctor.id) is not None,  # needed for signing
        "intake_id": str(form.id) if form else None,  # whose notes hold the whole record
        "papers": [_paper(session, paper) for paper in papers],
    }


def _is_current(draft: DischargeDraft, version: str) -> bool:
    return (draft.version, draft.prompt_version, draft.checks_version) == (
        version, PROMPT_VERSION, CHECKS_VERSION)


def _run(factory: sessionmaker[Session], doctor: User, action: str, admission_id: uuid.UUID,
         work: Callable = lambda session, row: None) -> dict:
    """Runs one step on a stay and gives the new page. work returns what is wrong, or None."""
    result = None
    with factory.begin() as session:
        row = next((row for row in _latest(session) if row.id == admission_id), None)
        if row is None:
            problem = NOT_FOUND
        else:
            # Doctors who sign for the same patient, here or a prescription, wait for each other.
            session.scalar(select(User).where(User.id == row.patient_id)
                           .with_for_update(key_share=True))
            problem = work(session, row) if has_consent(session, row.patient_id) else NO_CONSENT
        audit(session, doctor.id, action, admission_id, "denied" if problem else "ok")
        if not problem:
            session.flush()
            result = _view(session, row, doctor)
    if problem:
        raise HTTPException(*problem)
    return result


def open_stay(factory: sessionmaker[Session], doctor: User, admission_id: uuid.UUID) -> dict:
    return _run(factory, doctor, "stay.open", admission_id)


def add_note(factory: sessionmaker[Session], doctor: User, admission_id: uuid.UUID,
             note_id: uuid.UUID, text: str) -> dict:
    def work(session: Session, row: Admission):
        found = session.get(StayNote, note_id)
        if found is None:
            session.add(StayNote(id=note_id, admission_id=row.id, doctor_id=doctor.id, text=text,
                                 created_at=datetime.now(timezone.utc)))
        elif (found.admission_id, found.doctor_id) != (row.id, doctor.id):
            return NOT_FOUND
        return None  # a double click changes nothing

    return _run(factory, doctor, "stay.note", admission_id, work)


def remove_note(factory: sessionmaker[Session], doctor: User, admission_id: uuid.UUID,
                note_id: uuid.UUID) -> dict:
    """Only by the doctor who wrote it. The database keeps it."""
    def work(session: Session, row: Admission):
        note = session.get(StayNote, note_id)
        if note is None or (note.admission_id, note.doctor_id) != (row.id, doctor.id):
            return NOT_FOUND
        note.removed_at = note.removed_at or datetime.now(timezone.utc)
        return None

    return _run(factory, doctor, "stay.note_remove", admission_id, work)


def _ask_ai(gateway: LLMGateway | None, facts: list[dict]) -> tuple[list[dict] | None, str | None]:
    """The AI's sentences and the model that wrote them, or None. A doctor can always go on without the AI."""
    if gateway is None:
        return None, None
    try:
        raw = gateway.complete(build_prompt(facts))
        return parse_answer(raw), answered_by(gateway, raw)
    except GatewayError as exc:
        reason = exc.category
    except UnusableAnswer:
        reason = "unreadable"
    logger.warning("discharge ai did not answer: %s", reason)
    return None, None


def write_draft(factory: sessionmaker[Session], gateway: LLMGateway | None, doctor: User,
                admission_id: uuid.UUID) -> dict:
    """Without the AI, the draft is the record in fixed words."""
    asked: dict = {}

    def look(session: Session, row: Admission):
        record = _record(session, row)
        asked.update(version=_version(record), without_ai=_no_ai(session, row),
                     facts=build_stay_facts(record, session.get(User, row.patient_id).name))
        return None

    view = _run(factory, doctor, "discharge.draft", admission_id, look)
    saved = view["draft"]
    if saved and not saved["outdated"] and saved["without_ai"] != "unavailable":
        return view  # nothing changed, so no AI request is spent

    # The database is not held open during the slow AI call.
    sentences, model = (None, None) if asked["without_ai"] else _ask_ai(gateway, asked["facts"])
    if sentences is None and not asked["without_ai"]:
        asked["without_ai"] = "unavailable"
    text, dropped = write_text(sentences or [], asked["facts"])
    if dropped and not asked["without_ai"]:
        logger.warning("discharge draft: own words=%s prompt=%s", dropped, PROMPT_VERSION)

    def save(session: Session, row: Admission):
        session.add(DischargeDraft(
            admission_id=row.id, text=text, dropped=dropped,
            model_id=model,
            prompt_version=PROMPT_VERSION, checks_version=CHECKS_VERSION, written_for=doctor.id,
            **asked))
        return None

    # Checks the consent again: it may have been withdrawn during the AI call.
    return _run(factory, doctor, "discharge.draft_save", admission_id, save)


def sign(factory: sessionmaker[Session], doctor: User, admission_id: uuid.UUID,
         data: PaperIn) -> dict:
    def work(session: Session, row: Admission):
        found = session.get(DischargePaper, data.paper_id)
        if found:  # a double click signs only once
            return None if (found.admission_id, found.doctor_id) == (row.id, doctor.id) \
                else NOT_FOUND
        if _signed(session, row.id):
            return ALREADY
        details = prescriber_details(session.get(Prescriber, doctor.id))
        if details is None:
            return 409, "Please save your registration number and signature first."
        record = _record(session, row)
        if data.version != _version(record):
            return CHANGED
        saved = _saved_allergies(session, row.patient_id)
        if data.no_allergies and saved:
            return 409, (f"You ticked no known allergies, but the patient's record says \"{saved}\". "
                         "Please write it on the papers.")
        draft = session.get(DischargeDraft, data.draft_id) if data.draft_id else None
        session.add(DischargePaper(
            id=data.paper_id, number=new_number("DP"), admission_id=row.id,
            patient_id=row.patient_id, doctor_id=doctor.id,
            draft_id=draft.id if draft and draft.admission_id == row.id else None,
            signed_at=datetime.now(timezone.utc),
            content={
                "doctor": details,
                "patient": {"name": data.patient_name, "age_years": data.age_years,
                            "sex": data.sex},
                "allergies": data.allergies,  # empty means: asked, and none known
                "admitted_day": _day(row.admitted_at),
                "wards": [bed["ward"] for bed in record["beds"]],
                "diagnosis": data.diagnosis,
                "course": data.course,
                "condition": data.condition,
                # The values of a result that no doctor has read stay off the papers.
                "tests": [{**test, "flagged": test["flagged"] if test["state"] == "read" else []}
                          for test in record["tests"]],
                "medicines": record["medicines"],
                "advice": data.advice,
                "next_visit": record["next_visit"],
                "follow_up": record["follow_up"],
            }))
        return None

    try:
        return _run(factory, doctor, "discharge.sign", admission_id, work)
    except IntegrityError:  # another doctor signed at the same moment
        raise HTTPException(*ALREADY) from None


def cancel(factory: sessionmaker[Session], doctor: User, admission_id: uuid.UUID,
           paper_id: uuid.UUID, reason: str) -> dict:
    """Any doctor can do it, because the one who signed may not be at work. The patient reads why."""
    def work(session: Session, row: Admission):
        paper = session.get(DischargePaper, paper_id)
        if paper is None or paper.admission_id != row.id:
            return NOT_FOUND
        if paper.cancelled_at is None:  # the first reason stays
            paper.cancelled_at, paper.cancelled_by = datetime.now(timezone.utc), doctor.id
            paper.cancel_reason = reason
        return None

    return _run(factory, doctor, "discharge.cancel", admission_id, work)


def _paper(session: Session, row: DischargePaper) -> dict:
    signed_at, left_at = as_utc(row.signed_at), session.get(Admission,
                                                            row.admission_id).discharged_at
    stopped = {page["number"] for page in pages_of(session, row.patient_id) if page["cancelled"]}
    return {
        "id": str(row.id),
        "number": row.number,
        "signed_day": clinic_day(signed_at).isoformat(),
        "signed_time": clock(signed_at),
        # The day in the beds list, or the day of signing while the patient is still here.
        "home_day": _day(left_at) if left_at else clinic_day(signed_at).isoformat(),
        "cancelled": row.cancelled_at is not None,
        "cancel_reason": row.cancel_reason,
        **row.content,
        # Signed papers do not change, so a prescription cancelled later is marked on them.
        "medicines": [{**m, "stopped": m["number"] in stopped} for m in row.content["medicines"]],
    }


def my_papers(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "discharge.mine")
        return [_paper(session, row) for row in session.scalars(
            select(DischargePaper).where(DischargePaper.patient_id == patient.id)
            .order_by(DischargePaper.signed_at.desc()))]
