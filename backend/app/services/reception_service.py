"""What reception can do: book for people at the desk and people who phone.

Reception sees names, phone numbers and times. It never sees the reason of a visit, a form or a
record. No AI takes part.
"""

import re
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import (
    Appointment, ConsentRecord, DeskPatient, DoctorHours, FollowUpCall, PatientProfile,
    Prescription, TestOrder, User)
from backend.app.schemas.reception import DeskBooking, DeskPatientIn
from backend.app.services.accounts import NOTICE_VERSION, audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clock, day_start
from backend.app.services.appointment_service import (
    NOT_FOUND, appointments_of, book, cancel_mine, progress_of)
from backend.app.services.follow_up_service import to_call as follow_ups_to_call
from backend.app.services.lab_service import waiting_for_result

MOST_FOUND = 10
MISSED_DAYS = {"visit": 7, "test": 14}  # older ones are no longer on the list to call
LOCAL_DIGITS = 10  # +91 98765 43210 and 098765 43210 are the same phone
PHONE = func.coalesce(DeskPatient.phone, PatientProfile.phone, "")
SHOWN = ("id", "doctor", "day", "time", "status", "can_cancel", "video")  # not the reason of the visit


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text)[-LOCAL_DIGITS:]


def _digits_in_sql(column):
    for sign in " ()-+":
        column = func.replace(column, sign, "")
    return column


def _patients():
    return (select(User, PHONE)
            .outerjoin(DeskPatient, DeskPatient.user_id == User.id)
            .outerjoin(PatientProfile, PatientProfile.user_id == User.id)
            .where(User.role == "patient", User.is_active.is_(True)))


def _patient_view(session: Session, user: User, phone: str) -> dict:
    return {
        "id": str(user.id),
        "name": user.name,
        "phone": phone,
        "has_account": user.oidc_subject is not None,
        "coming_up": [{field: row[field] for field in SHOWN}
                      for row in appointments_of(session, user.id) if row["can_cancel"]],
    }


def find_patients(factory: sessionmaker[Session], staff: User, text: str) -> list[dict]:
    """By a part of the name or the phone number. Without consent, a patient is not shown."""
    text = " ".join(text.split())
    if re.search(r"[^\d ()+-]", text):
        if len(text) < 2:
            raise HTTPException(422, "Type at least 2 letters of the name.")
        matches = User.name.icontains(text, autoescape=True)
    else:
        if len(_digits(text)) < 4:
            raise HTTPException(422, "Type at least 4 digits of the phone number.")
        matches = _digits_in_sql(PHONE).contains(_digits(text))
    found = []
    with factory.begin() as session:
        for user, phone in session.execute(_patients().where(matches).order_by(User.name)).all():
            if has_consent(session, user.id):
                found.append(_patient_view(session, user, phone))
            if len(found) == MOST_FOUND:
                break
        audit(session, staff.id, "reception.search")
    return found


def add_patient(factory: sessionmaker[Session], staff: User, data: DeskPatientIn) -> dict:
    """The same name and phone again gives the same patient, not a second one."""
    with factory.begin() as session:
        same = session.execute(_patients().where(
            func.lower(User.name) == data.full_name.lower(),
            _digits_in_sql(PHONE).endswith(_digits(data.phone)))).all()
        with_account = any(user.oidc_subject and has_consent(session, user.id)
                           for user, _ in same)
        user = next((user for user, _ in same if user.oidc_subject is None), None)
        if not with_account:
            if user is None:
                new_id = uuid.uuid4()
                user = User(id=new_id, username=f"desk-{new_id.hex[:12]}",
                            full_name=data.full_name, role="patient", is_active=True)
                session.add(user)
                session.flush()
                session.add(DeskPatient(user_id=user.id, phone=data.phone, added_by=staff.id))
            if not has_consent(session, user.id):
                session.add(ConsentRecord(user_id=user.id, notice_version=NOTICE_VERSION,
                                          granted=True, recorded_by=staff.id))
                audit(session, staff.id, "reception.consent", user.id)
            session.flush()
            audit(session, staff.id, "reception.patient_add", user.id)
            return _patient_view(session, user, data.phone)
    raise HTTPException(409, "This person has a MediFlow account. Search for the name and choose "
                             "it, so that the booking also appears in their account.")


def withdraw(factory: sessionmaker[Session], staff: User, patient_id: uuid.UUID) -> dict:
    """The patient no longer agrees. Coming bookings end, because nobody could see whose they are."""
    with factory.begin() as session:
        # Waits for a booking that another receptionist is making at this moment.
        user = session.scalar(select(User).where(User.id == patient_id).with_for_update())
        found = session.get(DeskPatient, patient_id) is not None
        cancelled = []
        if found:
            session.add(ConsentRecord(user_id=user.id, notice_version=NOTICE_VERSION,
                                      granted=False, recorded_by=staff.id))
            cancelled = session.scalars(select(Appointment).where(
                Appointment.patient_id == user.id, Appointment.status == "booked",
                Appointment.starts_at > datetime.now(timezone.utc)).with_for_update()).all()
            for row in cancelled:
                row.status, row.cancelled_by = "cancelled", "patient"
        audit(session, staff.id, "reception.withdraw", patient_id, "ok" if found else "denied")
    if not found:  # someone with an account does this in their own account
        raise HTTPException(*NOT_FOUND)
    return {"cancelled": len(cancelled)}


def book_for(factory: sessionmaker[Session], staff: User, data: DeskBooking) -> dict:
    with factory(expire_on_commit=False) as session:
        patient = session.get(User, data.patient_id)
    if patient is None or patient.role != "patient" or not patient.is_active:
        raise HTTPException(*NOT_FOUND)
    reply = book(factory, patient, data.doctor_id, data.starts_at, data.reason, staff, data.via,
                 data.video)
    if reply["booked"]:
        reply["appointment"] = {field: reply["appointment"][field] for field in SHOWN}
    return reply


def cancel(factory: sessionmaker[Session], staff: User, appointment_id: uuid.UUID) -> dict:
    row = cancel_mine(factory, staff, appointment_id, is_staff=True)
    return {field: row[field] for field in SHOWN}


def _rows(session: Session, *where):
    return session.execute(
        select(Appointment, DoctorHours.display_name, User, PHONE)
        .join(DoctorHours, DoctorHours.doctor_id == Appointment.doctor_id)
        .join(User, User.id == Appointment.patient_id)
        .outerjoin(DeskPatient, DeskPatient.user_id == User.id)
        .outerjoin(PatientProfile, PatientProfile.user_id == User.id)
        .where(*where).order_by(Appointment.starts_at, DoctorHours.display_name)).all()


def _to_call():
    """The clinic cancelled, and this patient has no account in which to read it."""
    return (Appointment.status == "cancelled",
            Appointment.cancelled_by.in_(("clinic", "rejected")),
            Appointment.told_at.is_(None), Appointment.starts_at > datetime.now(timezone.utc),
            User.oidc_subject.is_(None))


def _missed_visits(session: Session, today: date) -> list[tuple]:
    """The doctor pressed "Did not come", and the patient has not booked again."""
    now = datetime.now(timezone.utc)
    rows = _rows(session, Appointment.status == "no_show", Appointment.told_at.is_(None),
                 Appointment.starts_at >= day_start(today - timedelta(days=MISSED_DAYS["visit"])))
    progress = progress_of(session, [row for row, *_ in rows])
    booked_again = set(session.scalars(select(Appointment.patient_id).where(
        Appointment.status.in_(("requested", "booked")), Appointment.starts_at > now)))
    return [(row, doctor, patient, phone) for row, doctor, patient, phone in rows
            if progress[row.id]["status"] == "no_show" and patient.id not in booked_again]


def _late_tests(session: Session, today: date) -> list[tuple]:
    """No result came in, and the patient has not asked for a reminder on a later day."""
    rows = session.execute(_patients().add_columns(TestOrder).join(
        TestOrder, TestOrder.patient_id == User.id).where(
            TestOrder.due_day < today,
            TestOrder.due_day >= today - timedelta(days=MISSED_DAYS["test"]),
            TestOrder.called_at.is_(None),
            TestOrder.remind_day.is_(None) | (TestOrder.remind_day < today))
        .order_by(TestOrder.due_day)).all()
    waiting = {order.id for order in waiting_for_result(session, [order for *_, order in rows])}
    return [(order, patient, phone) for patient, phone, order in rows if order.id in waiting]


def _follow_ups(session: Session) -> list[dict]:
    """The doctor asked the patient to come back, and nothing is booked. "day" is around when."""
    rows = follow_ups_to_call(session)
    people = {user.id: (user.name, phone) for user, phone in session.execute(
        _patients().where(User.id.in_([row.patient_id for row in rows])))}
    return [{"kind": "follow_up", "id": str(row.id), "time": None, "doctor": row.doctor,
             "day": row.plan.due_day.isoformat(), "patient": people[row.patient_id][0],
             "phone": people[row.patient_id][1], "patient_id": str(row.patient_id),
             "doctor_id": str(row.doctor_id)}
            for row in rows if row.patient_id in people]


def missed_calls(session: Session, today: date) -> list[dict]:
    """Who missed a visit or a test, or did not book again, and should get a call.

    It never says which test, and never why the doctor wants to see the patient again.
    """
    visits = [{"kind": "visit", "id": str(row.id), "time": clock(row.starts_at), "doctor": doctor,
               "day": clinic_day(as_utc(row.starts_at)).isoformat(), "patient": patient.name,
               "phone": phone}
              for row, doctor, patient, phone in _missed_visits(session, today)
              if has_consent(session, patient.id)]
    tests = [{"kind": "test", "id": str(order.id), "time": None,
              "doctor": order.content["doctor"]["full_name"], "day": order.due_day.isoformat(),
              "patient": patient.name, "phone": phone}
             for order, patient, phone in _late_tests(session, today)
             if has_consent(session, patient.id)]
    return sorted(visits + tests + _follow_ups(session), key=lambda call: call["day"])


def called(factory: sessionmaker[Session], staff: User, kind: str, item_id: uuid.UUID) -> dict:
    """Takes a missed visit, a late test or a follow-up off the list. A second click changes nothing."""
    now = datetime.now(timezone.utc)
    with factory.begin() as session:
        if kind == "visit":
            row = session.get(Appointment, item_id)
            found = row is not None and row.status == "no_show"
            if found:
                row.told_at = row.told_at or now
        elif kind == "follow_up":
            row = session.scalar(select(Prescription).where(Prescription.id == item_id)
                                 .with_for_update())
            found = row is not None and bool(row.content.get("follow_up_days"))
            if found and session.get(FollowUpCall, item_id) is None:
                session.add(FollowUpCall(prescription_id=item_id))
        else:
            row = session.get(TestOrder, item_id)
            found = row is not None and row.due_day < clinic_day()
            if found:
                row.called_at = row.called_at or now
        audit(session, staff.id, f"reception.called_{kind}", item_id, "ok" if found else "denied")
    if not found:
        raise HTTPException(*NOT_FOUND)
    return {"id": str(item_id)}


def cancelled_calls(session: Session) -> list[dict]:
    """Whom reception must tell that the clinic cancelled."""
    return [{
        "id": str(row.id),
        "day": clinic_day(as_utc(row.starts_at)).isoformat(),
        "time": clock(row.starts_at),
        "doctor": doctor,
        "patient": patient.name,
        "phone": phone,
        "clinic_reason": row.clinic_reason,  # the doctor wrote it for the patient
    } for row, doctor, patient, phone in _rows(session, *_to_call())
        if has_consent(session, patient.id)]


def clinic_day_list(factory: sessionmaker[Session], staff: User, day: date | None) -> dict:
    """Every doctor's appointments on one day, and the patients whom reception must call."""
    today = clinic_day()
    day = day or today
    with factory.begin() as session:
        rows = _rows(session, Appointment.status != "cancelled",
                     Appointment.starts_at >= day_start(day),
                     Appointment.starts_at < day_start(day + timedelta(days=1)))
        progress = progress_of(session, [row for row, *_ in rows])
        now, appointments = datetime.now(timezone.utc), []
        for row, doctor, patient, phone in rows:
            shown, status = has_consent(session, patient.id), progress[row.id]["status"]
            appointments.append({
                "id": str(row.id),
                "time": clock(row.starts_at),
                "doctor": doctor,
                "patient": patient.name if shown else None,
                "phone": phone if shown else None,
                "status": status,
                "video": row.video,
                "booked_via": row.booked_via,
                "can_cancel": status in ("requested", "booked") and as_utc(row.starts_at) > now,
            })
        calls, missed = cancelled_calls(session), missed_calls(session, today)
        audit(session, staff.id, "reception.day")
    return {"day": day.isoformat(), "today": today.isoformat(),
            "appointments": appointments, "to_call": calls, "missed": missed}


def told(factory: sessionmaker[Session], staff: User, appointment_id: uuid.UUID) -> dict:
    with factory.begin() as session:
        row = session.scalar(select(Appointment).join(User, User.id == Appointment.patient_id)
                             .where(Appointment.id == appointment_id, *_to_call()))
        if row:  # a second click changes nothing
            row.told_at = datetime.now(timezone.utc)
            audit(session, staff.id, "reception.told", appointment_id)
    return {"id": str(appointment_id)}
