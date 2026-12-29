"""One list of everything in the clinic that waits too long, and who should act. No AI takes part.

Doctors and reception see the same list. It names the patient, the doctor and the kind of thing,
but never a test, a form, a message or an illness, because reception must not see those.
"""

import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import (
    Appointment, DoctorHours, DraftSummary, Handover, IntakeRecord, PatientConcern, PatientReport,
    Prescriber, TestOrder, User, Visit)
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clock
from backend.app.services.appointment_service import progress_of
from backend.app.services.discharge_service import left_without_papers
from backend.app.services.follow_up_service import not_booked
from backend.app.services.lab_service import waiting_for_result
from backend.app.services.reception_service import MISSED_DAYS, cancelled_calls, missed_calls
from backend.app.services.visit_service import URGENT_CARRY_OVER

URGENT_LATE = timedelta(minutes=15)
LATE = timedelta(hours=24)  # for a request, a result, a report, an AI summary or a message
OPEN_VISIT_DAYS = 7
QUESTION_DAYS = 30
TEST_DAYS = 60


def _item(kind: str, owner: str, row_id: uuid.UUID, patient_id: uuid.UUID, since: date,
          doctor_id: uuid.UUID | None = None, urgent: bool = False, **more) -> dict:
    """owner is who should act: reception, doctor or patient. Without a doctor_id, any doctor can."""
    return {"kind": kind, "owner": owner, "id": str(row_id), "patient_id": patient_id,
            "since": since, "doctor_id": doctor_id, "urgent": urgent, "day": None, "time": None,
            **more}


def _day(at: datetime) -> date:
    return clinic_day(as_utc(at))


def _urgent_forms(session: Session, now: datetime) -> list[dict]:
    """As long as they are on Today's patients, where a doctor can call the patient in."""
    rows = session.scalars(
        select(IntakeRecord).outerjoin(Visit, Visit.intake_id == IntakeRecord.id)
        .outerjoin(Handover, Handover.intake_id == IntakeRecord.id)
        .where(IntakeRecord.escalated.is_(True), IntakeRecord.submitted_at < now - URGENT_LATE,
               IntakeRecord.submitted_at >= now - URGENT_CARRY_OVER, Visit.called_at.is_(None),
               Visit.done_at.is_(None), Handover.arrived_at.is_(None)))
    return [_item("urgent_form", "doctor", row.id, row.patient_id, _day(row.submitted_at),
                  urgent=True) for row in rows]


def _messages(session: Session, now: datetime) -> list[dict]:
    rows = session.scalars(select(PatientConcern).where(
        PatientConcern.read_at.is_(None),
        PatientConcern.urgent.is_(True) | (PatientConcern.created_at < now - LATE)))
    return [_item("message", "doctor", row.id, row.patient_id, _day(row.created_at),
                  urgent=row.urgent) for row in rows]


def _appointments(session: Session, now: datetime) -> list[dict]:
    """Requests without an answer, and visits that nobody marked as done."""
    asked = session.scalars(select(Appointment).where(
        Appointment.status == "requested", Appointment.starts_at > now,
        (Appointment.created_at < now - LATE) | (Appointment.starts_at < now + LATE)))
    items = [_item("request", "doctor", row.id, row.patient_id, _day(row.created_at),
                   row.doctor_id, day=_day(row.starts_at), time=clock(row.starts_at))
             for row in asked]
    before = list(session.scalars(select(Appointment).where(
        Appointment.status == "booked", Appointment.starts_at < now,
        Appointment.starts_at > now - timedelta(days=OPEN_VISIT_DAYS))))
    progress = progress_of(session, before)
    return items + [
        _item("open_visit", "doctor", row.id, row.patient_id, _day(row.starts_at), row.doctor_id,
              day=_day(row.starts_at), time=clock(row.starts_at))
        for row in before if progress[row.id]["status"] == "past"]


def _reports(session: Session, now: datetime) -> list[dict]:
    """Results and reports that no doctor has read, and questions that no patient has answered."""
    rows = session.execute(
        select(PatientReport.id, PatientReport.patient_id, PatientReport.order_id,
               PatientReport.status, PatientReport.confirmed_at, PatientReport.reviewed_at,
               PatientReport.safety_escalated, TestOrder.doctor_id, TestOrder.cancelled_at,
               TestOrder.completed_at)
        .outerjoin(TestOrder, TestOrder.id == PatientReport.order_id)
        .where(PatientReport.status != "pending_confirmation",
               PatientReport.confirmed_at.is_not(None))
        .order_by(PatientReport.confirmed_at)).all()
    # A later report answers the question about an earlier one.
    newest = {(row.patient_id, row.order_id): as_utc(row.confirmed_at) for row in rows}
    items = []
    for row in rows:
        closed = row.cancelled_at or row.completed_at
        if row.status == "submitted_for_review":
            if not closed and (row.safety_escalated or as_utc(row.confirmed_at) < now - LATE):
                items.append(_item("result" if row.order_id else "report", "doctor", row.id,
                                   row.patient_id, _day(row.confirmed_at), row.doctor_id,
                                   urgent=row.safety_escalated))
        elif row.status == "needs_clarification" and not closed and row.reviewed_at:
            asked = as_utc(row.reviewed_at)
            if (now - timedelta(days=QUESTION_DAYS) < asked
                    and newest[row.patient_id, row.order_id] <= asked):
                items.append(_item("question", "patient", row.id, row.patient_id, _day(asked),
                                   row.doctor_id))
    return items


def _drafts(session: Session, now: datetime) -> list[dict]:
    rows = session.execute(
        select(DraftSummary.id, DraftSummary.created_at, IntakeRecord.patient_id)
        .join(IntakeRecord, IntakeRecord.id == DraftSummary.intake_id)
        .where(DraftSummary.review_status == "pending_review",
               DraftSummary.created_at < now - LATE))
    return [_item("draft", "doctor", draft_id, patient_id, _day(created))
            for draft_id, created, patient_id in rows]


def _late_tests(session: Session, today: date) -> list[dict]:
    """Late tests that are not on reception's list: the patient chose a later day for a reminder,
    or a call did not help, and then the doctor decides."""
    orders = list(session.scalars(select(TestOrder).where(
        TestOrder.due_day < today, TestOrder.due_day >= today - timedelta(days=TEST_DAYS))))
    items = []
    for row in waiting_for_result(session, orders):
        if row.remind_day and row.remind_day >= today:
            items.append(_item("test_later", "patient", row.id, row.patient_id, row.due_day,
                               row.doctor_id, day=row.remind_day))
        elif row.called_at or row.due_day < today - timedelta(days=MISSED_DAYS["test"]):
            items.append(_item("test_no_result", "doctor", row.id, row.patient_id, row.due_day,
                               row.doctor_id, day=row.due_day))
    return items


def _offered(session: Session, today: date, calls: list[dict]) -> list[dict]:
    """The follow-up agent has offered times, and it is too early for a call."""
    called = {call["id"] for call in calls}
    return [_item("offered", "patient", row.id, row.patient_id, row.plan.offer_day, row.doctor_id,
                  day=row.plan.due_day, call_day=row.plan.call_day)
            for row in not_booked(session)
            if row.plan.offer_day <= today < row.plan.call_day and str(row.id) not in called]


def _no_papers(session: Session) -> list[dict]:
    """The patient went home, and no doctor has signed the discharge papers."""
    return [_item("no_papers", "doctor", row.id, row.patient_id, _day(row.discharged_at),
                  row.doctor_id) for row in left_without_papers(session)]


def _doctor_names(session: Session, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
    return dict(session.execute(
        select(User.id, func.coalesce(DoctorHours.display_name, Prescriber.full_name, User.name))
        .outerjoin(DoctorHours, DoctorHours.doctor_id == User.id)
        .outerjoin(Prescriber, Prescriber.doctor_id == User.id).where(User.id.in_(ids))).all())


def _of_reception(calls: list[dict], cancelled: list[dict]) -> list[dict]:
    """Reception's own lists, which already have the names and are already checked for consent."""
    items = [{**call, "since": call["day"]} for call in calls]
    items += [{**call, "kind": "cancelled", "since": None} for call in cancelled]
    return [{"owner": "reception", "urgent": False, **item} for item in items]


def board(factory: sessionmaker[Session], staff: User) -> list[dict]:
    """Urgent things first, then what waits longest. mine: this person should act."""
    now, today = datetime.now(timezone.utc), clinic_day()
    with factory.begin() as session:
        calls = missed_calls(session, today)
        found = [*_urgent_forms(session, now), *_messages(session, now),
                 *_appointments(session, now), *_reports(session, now), *_drafts(session, now),
                 *_late_tests(session, today), *_no_papers(session),
                 *_offered(session, today, calls)]
        shown = {patient_id: has_consent(session, patient_id)
                 for patient_id in {item["patient_id"] for item in found}}
        found = [item for item in found if shown[item["patient_id"]]]
        names = {row.id: row.name for row in session.scalars(
            select(User).where(User.id.in_(shown)))}
        doctors = _doctor_names(session, {item["doctor_id"] for item in found} - {None})
        items = _of_reception(calls, cancelled_calls(session))
        for item in found:
            doctor_id, patient_id = item.pop("doctor_id"), item.pop("patient_id")
            items.append({
                **{key: value.isoformat() if isinstance(value, date) else value
                   for key, value in item.items()},
                "doctor": doctors.get(doctor_id), "patient": names[patient_id],
                "mine": item["owner"] == "doctor" and doctor_id in (None, staff.id)})
        audit(session, staff.id, "stuck.open")
    for item in items:
        if staff.role == "reception":
            item["mine"] = item["owner"] == "reception"
        else:
            item.setdefault("mine", False)
            item.pop("phone", None)  # reception makes the calls
    return sorted(items, key=lambda item: (not item["urgent"], item["since"] or ""))
