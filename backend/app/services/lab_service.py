"""Tests a doctor orders, the clinic's own list of labs, and the results. No AI takes part."""

import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.radiation import check_tests
from backend.app.models import (
    DeskPatient, IntakeRecord, Lab, PatientReport, Prescriber, Prescription, TestOrder, User)
from backend.app.schemas.lab import LabIn, OrderIn
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day
from backend.app.services.prescription_service import (
    NOT_FOUND, access_problem, doctor_profile, new_number, not_seen, prescriber_details)
from backend.app.services.profile_service import for_desk, for_doctor

MAX_LISTED = 200  # newest orders on the doctor's page
REMIND_DAYS = 14  # how far ahead a patient can ask for a new reminder


def _lab_view(lab: Lab) -> dict:
    return {"id": str(lab.id), "name": lab.name, "address": lab.address, "phone": lab.phone,
            "hours": lab.hours, "tests": lab.tests, "active": lab.active}


def list_labs(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    with factory.begin() as session:
        audit(session, clinician.id, "lab.list")
        return [_lab_view(lab) for lab in session.scalars(select(Lab).order_by(Lab.name))]


def save_lab(factory: sessionmaker[Session], clinician: User, lab_id: uuid.UUID,
             data: LabIn) -> dict:
    """Adds a lab or changes it. Orders that were already sent keep their own copy."""
    with factory.begin() as session:
        lab = session.merge(Lab(id=lab_id, **data.model_dump()))
        audit(session, clinician.id, "lab.save", lab_id)
        session.flush()
        return _lab_view(lab)


def _results(session: Session, orders: list[TestOrder]) -> dict[uuid.UUID, list[PatientReport]]:
    """The reports that patients sent for these orders. Unconfirmed previews are left out."""
    found: dict = {order.id: [] for order in orders}
    for report in session.scalars(
            select(PatientReport)
            .where(PatientReport.order_id.in_(list(found)),
                   PatientReport.status != "pending_confirmation")
            .order_by(PatientReport.confirmed_at)):
        found[report.order_id].append(report)
    return found


def _status(order: TestOrder, results: list[PatientReport]) -> str:
    if order.cancelled_at:
        return "cancelled"
    if order.completed_at:
        return "complete"
    if any(r.status == "submitted_for_review" for r in results):
        return "result_in"
    return "result_seen" if results else "ordered"


def waiting_for_result(session: Session, orders: list[TestOrder]) -> list[TestOrder]:
    results = _results(session, orders)
    return [order for order in orders if _status(order, results[order.id]) == "ordered"]


def _views(session: Session, orders: list[TestOrder]) -> list[dict]:
    results, today = _results(session, orders), clinic_day()
    phones = {row.user_id: row.phone for row in session.scalars(select(DeskPatient).where(
        DeskPatient.user_id.in_([order.patient_id for order in orders])))}
    views = []
    for order in orders:
        status = _status(order, results[order.id])
        views.append({
            "id": str(order.id),
            "number": order.number,
            "intake_id": str(order.intake_id),
            "ordered_day": clinic_day(as_utc(order.created_at)).isoformat(),
            "due_day": order.due_day.isoformat(),
            "days_left": (order.due_day - today).days,  # below 0: the day has passed
            "late": status == "ordered" and order.due_day < today,
            "status": status,
            "cancel_reason": order.cancel_reason,
            "reminder": order.reminder,
            "reminded_day": clinic_day(as_utc(order.reminded_at)).isoformat()
            if order.reminded_at else None,
            # The patient asked to be reminded on this day.
            "remind_day": order.remind_day.isoformat() if order.remind_day else None,
            # Only for a patient without an account, who sees nothing here and must be called.
            "desk_phone": phones.get(order.patient_id),
            "results": [{"report_id": str(r.id), "title": r.title, "status": r.status,
                         "urgent": r.safety_escalated} for r in results[order.id]],
            **order.content,
        })
    return views


def _of_patient(session: Session, patient_id: uuid.UUID) -> list[TestOrder]:
    return list(session.scalars(select(TestOrder).where(TestOrder.patient_id == patient_id)
                                .order_by(TestOrder.created_at.desc())))


def start(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID) -> dict:
    """Everything the order page needs for one patient."""
    data = None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        if not problem:
            rows = _of_patient(session, intake.patient_id)
            signed = session.scalars(
                select(Prescription).where(Prescription.patient_id == intake.patient_id)
                .order_by(Prescription.signed_at.desc()).limit(1)).first()
            last = (rows[0] if rows else signed)
            data = {
                "patient": session.get(User, intake.patient_id).name,
                "age_years": intake.age_years,
                "pregnancy_status": intake.pregnancy_status,
                "main_concern": intake.main_concern,
                "not_seen": not_seen(session, intake),
                "prescriber": doctor_profile(session.get(Prescriber, doctor.id)),
                "profile": for_doctor(session, intake.patient_id),
                "desk": for_desk(session, intake),
                "last": {"name": last.content["patient"]["name"],
                         "sex": last.content["patient"]["sex"]} if last else None,
                "labs": [_lab_view(lab) for lab in session.scalars(
                    select(Lab).where(Lab.active.is_(True)).order_by(Lab.name))],
                "orders": [{**view, "mine": row.doctor_id == doctor.id}
                           for row, view in zip(rows, _views(session, rows))],
            }
        audit(session, doctor.id, "test_order.open", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return data


def order(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID,
          data: OrderIn) -> dict:
    result = None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        if not problem:
            # Orders for one patient wait for each other, so a double click cannot order twice.
            session.scalar(select(User).where(User.id == intake.patient_id)
                           .with_for_update(key_share=True))
            row = session.get(TestOrder, data.order_id)
            if row is None:
                problem, row = _order(session, doctor, intake, data)
            elif (row.doctor_id, row.intake_id) != (doctor.id, intake.id):
                problem = NOT_FOUND
            result = None if problem else _views(session, [row])[0]
        audit(session, doctor.id, "test_order.send", data.order_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def _order(session: Session, doctor: User, intake: IntakeRecord,
           data: OrderIn) -> tuple[tuple[int, str] | None, TestOrder | None]:
    prescriber = session.get(Prescriber, doctor.id)
    if prescriber is None:
        return (409, "Please save your registration number and signature first."), None
    if waiting := not_seen(session, intake):
        return (409, waiting), None
    lab, prices = None, {}
    if data.lab_id:
        lab = session.get(Lab, data.lab_id)
        if lab is None or not lab.active:
            return (409, "This lab is no longer on the clinic's list. Choose another one."), None
        prices = {test["name"].casefold(): test["price"] for test in lab.tests}
        missing = [test.name for test in data.tests if test.name.casefold() not in prices]
        if missing:  # never send a patient to a place that cannot do the test
            return (409, f"{lab.name} does not do: {', '.join(missing)}."), None
    warnings = check_tests([test.name for test in data.tests], age_years=intake.age_years,
                           pregnancy_status=intake.pregnancy_status)
    if set(warnings) - set(data.accepted):
        return (409, " ".join(warnings)), None
    row = TestOrder(
        id=data.order_id, number=new_number("TO"), intake_id=intake.id,
        patient_id=intake.patient_id, doctor_id=doctor.id,
        due_day=clinic_day() + timedelta(days=data.within_days),
        content={
            "doctor": prescriber_details(prescriber),
            "patient": {"name": data.patient_name, "age_years": intake.age_years,
                        "sex": data.sex},
            "tests": [{**test.model_dump(), "price": prices.get(test.name.casefold())}
                      for test in data.tests],
            "lab": {"name": lab.name, "address": lab.address, "phone": lab.phone,
                    "hours": lab.hours} if lab else None,
            "note": data.note.strip(),
        },
        warnings=warnings)
    session.add(row)
    session.flush()
    session.refresh(row)
    return None, row


def step(factory: sessionmaker[Session], doctor: User, order_id: uuid.UUID, name: str,
         reason: str) -> dict:
    """name is complete, reopen or cancel."""
    problem, result = None, None
    with factory.begin() as session:
        row = session.scalar(select(TestOrder).where(TestOrder.id == order_id).with_for_update())
        if row is None or row.doctor_id != doctor.id:
            problem = NOT_FOUND
        elif not has_consent(session, row.patient_id):
            problem = (409, "The patient has withdrawn consent.")
        elif row.cancelled_at:
            problem = None if name == "cancel" else (409, "This order was cancelled.")
        elif name == "cancel":
            if len(reason) < 3:
                problem = (422, "Write a short reason. The patient will read it.")
            elif row.completed_at or _results(session, [row])[row.id]:
                problem = (409, "A result has already come in, so this can't be cancelled. "
                                "Mark it as complete instead.")
            else:
                row.cancelled_at, row.cancel_reason = datetime.now(timezone.utc), reason
        else:
            row.completed_at = datetime.now(timezone.utc) if name == "complete" else None
        if not problem:
            session.flush()
            result = _views(session, [row])[0]
        audit(session, doctor.id, f"test_order.{name}", order_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def remind(factory: sessionmaker[Session], doctor: User, order_id: uuid.UUID, text: str) -> dict:
    """Shows the patient a reminder that the doctor has read and approved."""
    problem, result = None, None
    with factory.begin() as session:
        row = session.scalar(select(TestOrder).where(TestOrder.id == order_id).with_for_update())
        if row is None or row.doctor_id != doctor.id:
            problem = NOT_FOUND
        elif not has_consent(session, row.patient_id):
            problem = (409, "The patient has withdrawn consent.")
        elif session.get(DeskPatient, row.patient_id):
            problem = (409, "This patient has no account and cannot see a reminder. Please call.")
        elif _status(row, _results(session, [row])[row.id]) != "ordered":
            problem = (409, "This order no longer waits for a result, so no reminder is needed.")
        else:
            row.reminder, row.reminded_at = text, datetime.now(timezone.utc)
            session.flush()
            result = _views(session, [row])[0]
        audit(session, doctor.id, "test_order.remind", order_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def doctor_orders(factory: sessionmaker[Session], doctor: User) -> list[dict]:
    """The doctor's own orders. A patient who withdrew consent is left out."""
    with factory.begin() as session:
        rows = session.execute(
            select(TestOrder, User.name).join(User, User.id == TestOrder.patient_id)
            .where(TestOrder.doctor_id == doctor.id)
            .order_by(TestOrder.created_at.desc()).limit(MAX_LISTED)).all()
        allowed = {patient_id: has_consent(session, patient_id)
                   for patient_id in {row.patient_id for row, _ in rows}}
        rows = [(row, name) for row, name in rows if allowed[row.patient_id]]
        audit(session, doctor.id, "test_order.list")
        views = _views(session, [row for row, _ in rows])
        return [{**view, "username": name} for view, (_, name) in zip(views, rows)]


def orders_of(session: Session, patient_id: uuid.UUID) -> list[dict]:
    """Every test order of one patient, newest first. A doctor needs the patient's consent."""
    return _views(session, _of_patient(session, patient_id))


def my_orders(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "test_order.mine")
        return orders_of(session, patient.id)


def to_do(session: Session, patient_id: uuid.UUID) -> list[dict]:
    """The tests that the patient still has to do, the most urgent first."""
    orders = waiting_for_result(session, _of_patient(session, patient_id))
    return sorted(_views(session, orders), key=lambda view: view["due_day"])


def remind_me(factory: sessionmaker[Session], patient: User, order_id: uuid.UUID,
              day: date) -> dict:
    """The patient chooses a day for one more reminder. The doctor's own last day stays."""
    problem, result, today = None, None, clinic_day()
    with factory.begin() as session:
        row = session.scalar(select(TestOrder).where(TestOrder.id == order_id).with_for_update())
        if row is None or row.patient_id != patient.id:
            problem = NOT_FOUND
        elif not has_consent(session, patient.id):
            problem = (403, "Consent is required. You can give it under Privacy & consent.")
        elif not waiting_for_result(session, [row]):
            problem = (409, "This test no longer waits for a result, so no reminder is needed.")
        elif not today < day <= today + timedelta(days=REMIND_DAYS):
            problem = (422, f"Please choose a day within the next {REMIND_DAYS} days.")
        else:
            row.remind_day, row.remind_asked_at = day, datetime.now(timezone.utc)
            session.flush()
            result = _views(session, [row])[0]
        audit(session, patient.id, "test_order.remind_me", order_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def open_order_problem(session: Session, patient: User,
                       order_id: uuid.UUID) -> tuple[int, str] | None:
    """Why a report cannot be sent as the result of this order."""
    row = session.get(TestOrder, order_id)
    if row is None or row.patient_id != patient.id:
        return NOT_FOUND
    if row.cancelled_at or row.completed_at:
        return 409, "Your doctor has already closed this test order. Send it as a normal report."
    return None
