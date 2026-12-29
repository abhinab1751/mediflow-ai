"""Booking: free times, one patient per time, and the doctor's day."""

import uuid
from datetime import date, datetime, time, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import check_safety_text
from backend.app.models import Appointment, DoctorHours, Prescriber, User, Visit
from backend.app.schemas.departments import known_languages
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import (
    as_utc, clinic_day, clinic_zone, clock, day_start, first_forms, patients_in_room,
    video_open)
from backend.app.services.visit_service import visit_status

BOOKING_DAYS = 14  # today and the next 13 days
COMING_UP_NAMES = 3  # patients named for each day in the "Coming up" list
MAX_UPCOMING = 3  # so that one patient cannot take every time
SHOWN = ("qualification", "languages", "photo")  # of the doctor's profile, to everyone
TAKEN = (409, "This time has just been taken. Please choose another one.")
NOT_FOUND = (404, "Not found.")


def day_times(hours: DoctorHours, day: date) -> list[datetime]:
    """Every start time of one day, in UTC, whether it is booked or not."""
    if day.weekday() not in hours.weekdays or day.isoformat() in hours.days_off:
        return []
    parts = [(hours.start_time, hours.end_time)]
    if hours.break_start and hours.break_end:
        parts = [(hours.start_time, hours.break_start), (hours.break_end, hours.end_time)]
    step, times = timedelta(minutes=hours.slot_minutes), []
    for start, end in parts:
        at, stop = _at(day, start), _at(day, end)
        while at + step <= stop:
            times.append(at)
            at += step
    return times


def _at(day: date, clock_time: time) -> datetime:
    return datetime.combine(day, clock_time, clinic_zone()).astimezone(timezone.utc)


def _taken(session: Session, doctor_ids: list[uuid.UUID], first: date,
           last: date) -> dict[uuid.UUID, list[tuple[datetime, datetime]]]:
    rows = session.execute(
        select(Appointment.doctor_id, Appointment.starts_at, Appointment.minutes)
        .where(Appointment.doctor_id.in_(doctor_ids), Appointment.status != "cancelled",
               Appointment.starts_at >= day_start(first),
               Appointment.starts_at < day_start(last + timedelta(days=1))))
    taken: dict = {doctor_id: [] for doctor_id in doctor_ids}
    for doctor_id, starts_at, minutes in rows:
        start = as_utc(starts_at)
        taken[doctor_id].append((start, start + timedelta(minutes=minutes)))
    return taken


def _free(hours: DoctorHours, day: date, taken: list[tuple[datetime, datetime]],
          online: bool = True) -> list[datetime]:
    if online and not hours.accepting:  # reception can still book this doctor
        return []
    now, step = datetime.now(timezone.utc), timedelta(minutes=hours.slot_minutes)
    # Compares whole periods: a booking made before the doctor changed the length still counts.
    return [at for at in day_times(hours, day)
            if at > now and not any(at < end and start < at + step for start, end in taken)]


def _profile(row: Prescriber | None) -> dict:
    if row is None:
        return dict.fromkeys(SHOWN, "")
    return {**{field: getattr(row, field) for field in SHOWN},
            "languages": known_languages(row.languages)}


def _doctors(session: Session, online: bool = True) -> list[dict]:
    """Every doctor who takes bookings, with the free times of the next days.

    Reception (online is False) also gets the doctors whom patients cannot book online.
    """
    first = clinic_day()
    days = [first + timedelta(days=n) for n in range(BOOKING_DAYS)]
    doctors = session.scalars(
        select(DoctorHours).join(User, User.id == DoctorHours.doctor_id)
        .where(User.is_active.is_(True), User.role == "clinician",
               *((DoctorHours.accepting.is_(True),) if online else ()))
        .order_by(DoctorHours.display_name)).all()
    ids = [d.doctor_id for d in doctors]
    taken = _taken(session, ids, first, days[-1])
    profiles = {row.doctor_id: row for row in session.scalars(
        select(Prescriber).where(Prescriber.doctor_id.in_(ids)))}
    return [{
        "doctor_id": str(doctor.doctor_id),
        "name": doctor.display_name,
        "speciality": doctor.speciality,
        "department": doctor.department,
        **_profile(profiles.get(doctor.doctor_id)),
        "weekdays": doctor.weekdays,
        "start_time": _show(doctor.start_time),
        "end_time": _show(doctor.end_time),
        "break_start": _show(doctor.break_start),
        "break_end": _show(doctor.break_end),
        "minutes": doctor.slot_minutes,
        "video": doctor.video,
        "days": [{"day": day.isoformat(),
                  "times": [{"starts_at": at, "time": clock(at)}
                            for at in _free(doctor, day, taken[doctor.doctor_id], online)]}
                 for day in days],
    } for doctor in doctors]


def list_doctors(factory: sessionmaker[Session], user: User) -> list[dict]:
    with factory.begin() as session:
        audit(session, user.id, "doctor.list")
        return _doctors(session, online=user.role == "patient")


def public_doctors(factory: sessionmaker[Session]) -> list[dict]:
    with factory.begin() as session:
        return _doctors(session)


def book(factory: sessionmaker[Session], patient: User, doctor_id: uuid.UUID,
         starts_at: datetime, reason: str, staff: User | None = None,
         via: str | None = None, video: bool = False) -> dict:
    """Urgent words are never booked for later: the patient is told to get help now.

    staff is the receptionist who books for a patient, and via says how the patient asked.
    """
    actor = staff or patient
    safety = check_safety_text(reason)
    if safety["escalate"]:
        with factory.begin() as session:
            audit(session, actor.id, "appointment.book", outcome="urgent")
        return {"booked": False, **safety}
    starts_at = as_utc(starts_at)
    try:
        with factory.begin() as session:
            problem, appointment = _book(session, patient, doctor_id, starts_at, reason,
                                         staff, via, video)
            audit(session, actor.id, "appointment.book",
                  appointment.id if appointment else None, "denied" if problem else "ok")
            result = _patient_views(session, [appointment])[0] if appointment else None
    except IntegrityError:
        problem = TAKEN  # the database refused a second patient for this time
    if problem:
        raise HTTPException(*problem)
    return {"booked": True, "appointment": result}


def _upcoming(session: Session, patient_id: uuid.UUID) -> list[Appointment]:
    """From today on. An earlier visit of today still counts, also after its form was sent."""
    now = datetime.now(timezone.utc)
    rows = session.scalars(
        select(Appointment).where(Appointment.patient_id == patient_id,
                                  Appointment.status.in_(("requested", "booked")),
                                  Appointment.starts_at >= day_start(clinic_day())))
    # A request that nobody answered in time no longer counts.
    return [row for row in rows if row.status == "booked" or as_utc(row.starts_at) > now]


def _book(session: Session, patient: User, doctor_id: uuid.UUID, starts_at: datetime,
          reason: str, staff: User | None, via: str | None,
          video: bool) -> tuple[tuple[int, str] | None, Appointment | None]:
    # Bookings by the same patient, and for the same doctor, wait for each other here.
    session.scalar(select(User).where(User.id == patient.id).with_for_update(key_share=True))
    if not has_consent(session, patient.id):
        return ((409, "This patient has withdrawn consent, so nothing can be booked.") if staff
                else (403, "Consent is required. You can give it under Privacy & consent.")), None
    hours = session.scalar(select(DoctorHours).where(DoctorHours.doctor_id == doctor_id)
                           .with_for_update(key_share=True))
    doctor = session.get(User, doctor_id)
    if hours is None or not doctor.is_active or doctor.role != "clinician":
        return NOT_FOUND, None
    if video and not hours.video:
        return (409, "This doctor does not offer video visits. Please choose a visit at the "
                     "clinic."), None
    if video and patient.oidc_subject is None:
        return (409, "This patient has no account, so a video visit is not possible."), None
    today, day = clinic_day(), clinic_day(starts_at)
    if not today <= day < today + timedelta(days=BOOKING_DAYS):
        return (422, f"Please choose a day within the next {BOOKING_DAYS} days."), None
    upcoming = _upcoming(session, patient.id)
    if any(clinic_day(as_utc(row.starts_at)) == day for row in upcoming):
        return (409, f"{'This patient' if staff else 'You'} already "
                     f"{'has' if staff else 'have'} an appointment on this day. Cancel it first "
                     "to change the time."), None
    if len(upcoming) >= MAX_UPCOMING:
        return (409, f"{'A patient' if staff else 'You'} can have {MAX_UPCOMING} upcoming "
                     "appointments at a time."), None
    taken = _taken(session, [doctor_id], day, day)[doctor_id]
    if starts_at not in _free(hours, day, taken, online=staff is None):
        return TAKEN, None
    appointment = Appointment(id=uuid.uuid4(), doctor_id=doctor_id, patient_id=patient.id,
                              starts_at=starts_at, minutes=hours.slot_minutes, reason=reason,
                              video=video,
                              # The clinic's own staff do not wait for the doctor's answer.
                              status="booked" if staff or hours.auto_confirm else "requested",
                              booked_via=via, booked_by=staff.id if staff else None)
    session.add(appointment)
    session.flush()
    return None, appointment


def progress_of(session: Session, appointments: list[Appointment]) -> dict[uuid.UUID, dict]:
    """Status of each appointment, with the visit of that day when a form was sent."""
    forms = first_forms(session, appointments)
    visits = {visit.intake_id: visit for visit in session.scalars(
        select(Visit).where(Visit.intake_id.in_(list(forms.values()))))}
    now, today, progress = datetime.now(timezone.utc), clinic_day(), {}
    for row in appointments:
        intake_id, status = None, row.status
        if status == "requested" and as_utc(row.starts_at) <= now:
            status = "expired"  # nobody answered in time
        if status in ("booked", "no_show"):  # a late patient who sends the form is not a no-show
            intake_id = forms.get(row.id)
            if intake_id:
                status = visit_status(visits.get(intake_id))
                status = "form_sent" if status == "waiting" else status
            elif status == "booked" and clinic_day(as_utc(row.starts_at)) < today:
                status = "past"
        visit = visits.get(intake_id)
        progress[row.id] = {"status": status, "intake_id": str(intake_id) if intake_id else None,
                            "token": visit.token if visit else None}
    return progress


def _patient_views(session: Session, appointments: list[Appointment]) -> list[dict]:
    doctors = {row.doctor_id: row for row in session.scalars(
        select(DoctorHours).where(
            DoctorHours.doctor_id.in_([row.doctor_id for row in appointments])))}
    progress, today = progress_of(session, appointments), clinic_day()
    now = datetime.now(timezone.utc)
    views = []
    for row in appointments:
        at, state = as_utc(row.starts_at), progress[row.id]
        views.append({
            "id": str(row.id),
            "doctor": doctors[row.doctor_id].display_name,
            "speciality": doctors[row.doctor_id].speciality,
            "starts_at": at,
            "day": clinic_day(at).isoformat(),
            "time": clock(at),
            "reason": row.reason,
            "video": row.video,
            "can_join": video_open(row, state["status"]),
            "status": state["status"],
            "token": state["token"],
            "cancelled_by": row.cancelled_by,
            "clinic_reason": row.clinic_reason,
            "can_cancel": state["status"] in ("requested", "booked") and at > now,
            "can_send_form": state["status"] in ("booked", "no_show") and clinic_day(at) == today,
        })
    return views


def appointments_of(session: Session, patient_id: uuid.UUID) -> list[dict]:
    """Every appointment of one patient, by time. A doctor needs the patient's consent."""
    rows = session.scalars(
        select(Appointment).where(Appointment.patient_id == patient_id)
        .order_by(Appointment.starts_at)).all()
    return _patient_views(session, list(rows))


def my_appointments(factory: sessionmaker[Session], patient: User) -> list[dict]:
    with factory.begin() as session:
        audit(session, patient.id, "appointment.list")
        return appointments_of(session, patient.id)


def cancel_mine(factory: sessionmaker[Session], user: User, appointment_id: uuid.UUID,
                is_staff: bool = False) -> dict:
    """The patient cancels, or a receptionist does it because the patient asked."""
    problem, result = None, None
    with factory.begin() as session:
        row = _locked(session, appointment_id)
        if row is None or not is_staff and row.patient_id != user.id:
            problem = NOT_FOUND
        elif row.status != "cancelled":  # a double click is fine
            if not _patient_views(session, [row])[0]["can_cancel"]:
                problem = (409, "This appointment can no longer be cancelled here."
                                + ("" if is_staff else " Please call the clinic."))
            else:
                row.status, row.cancelled_by = "cancelled", "patient"
                session.flush()
        if not problem:
            result = _patient_views(session, [row])[0]
        audit(session, user.id, "appointment.cancel", appointment_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def _locked(session: Session, appointment_id: uuid.UUID) -> Appointment | None:
    return session.scalar(
        select(Appointment).where(Appointment.id == appointment_id).with_for_update())


def move(factory: sessionmaker[Session], patient: User, appointment_id: uuid.UUID,
         starts_at: datetime) -> dict:
    """Another time with the same doctor. The old time is only given up when the new one is saved.

    The new one follows the same rules as any booking, so the doctor may have to accept it first.
    """
    try:
        with factory.begin() as session:
            row = _locked(session, appointment_id)
            if row is None or row.patient_id != patient.id:
                raise HTTPException(*NOT_FOUND)
            if not _patient_views(session, [row])[0]["can_cancel"]:
                raise HTTPException(409, "This appointment can no longer be changed here. "
                                         "Please call the clinic.")
            row.status, row.cancelled_by = "cancelled", "patient"
            session.flush()
            problem, new = _book(session, patient, row.doctor_id, as_utc(starts_at), row.reason,
                                 None, None, row.video)
            if problem:
                raise HTTPException(*problem)  # this also undoes the line above
            audit(session, patient.id, "appointment.move", new.id)
            return _patient_views(session, [new])[0]
    except (HTTPException, IntegrityError) as failed:
        with factory.begin() as session:
            audit(session, patient.id, "appointment.move", appointment_id, "denied")
        if isinstance(failed, IntegrityError):  # someone else took the time at the same moment
            raise HTTPException(*TAKEN) from None
        raise


def times_to_move(session: Session, patient: User) -> list[dict]:
    """The patient's coming appointments, each with the days on which it could be instead."""
    rows = list(session.scalars(
        select(Appointment).where(Appointment.patient_id == patient.id,
                                  Appointment.status.in_(("requested", "booked")),
                                  Appointment.starts_at > datetime.now(timezone.utc))
        .order_by(Appointment.starts_at)))
    views = {view["id"]: view for view in _patient_views(session, rows)}
    rows = [row for row in rows if views[str(row.id)]["can_cancel"]]
    first, upcoming = clinic_day(), _upcoming(session, patient.id)
    found = []
    for row in rows:
        hours = session.get(DoctorHours, row.doctor_id)
        # Only one appointment a day is allowed, so the days of the others are left out. They are
        # counted like in _book, also those that cannot be moved any more.
        others = {clinic_day(as_utc(other.starts_at)) for other in upcoming if other is not row}
        days = [day for n in range(BOOKING_DAYS)
                if (day := first + timedelta(days=n)) not in others]
        taken = _taken(session, [row.doctor_id], first, days[-1])[row.doctor_id] if days else []
        found.append({
            **{key: views[str(row.id)][key] for key in ("id", "doctor", "day", "time", "status")},
            "needs_answer": not hours.auto_confirm,
            "days": [(day, [{"starts_at": at, "day": day.isoformat(), "time": clock(at)}
                            for at in _free(hours, day, taken)]) for day in days],
        })
    return found


def _show(value: time | None) -> str | None:
    return value.strftime("%H:%M") if value else None


def _hours_view(hours: DoctorHours | None) -> dict | None:
    if hours is None:
        return None
    return {
        "display_name": hours.display_name,
        "speciality": hours.speciality,
        "department": hours.department,
        "weekdays": hours.weekdays,
        "start_time": _show(hours.start_time),
        "end_time": _show(hours.end_time),
        "break_start": _show(hours.break_start),
        "break_end": _show(hours.break_end),
        "slot_minutes": hours.slot_minutes,
        "accepting": hours.accepting,
        "auto_confirm": hours.auto_confirm,
        "video": hours.video,
    }


def _requests(session: Session, doctor: User) -> list[dict]:
    """Every booking on any day that still needs this doctor's answer, soonest first."""
    rows = session.execute(
        select(Appointment, User.name).join(User, User.id == Appointment.patient_id)
        .where(Appointment.doctor_id == doctor.id, Appointment.status == "requested",
               Appointment.starts_at > datetime.now(timezone.utc))
        .order_by(Appointment.starts_at)).all()
    requests = []
    for row, name in rows:
        shown = has_consent(session, row.patient_id)
        requests.append({
            "id": str(row.id),
            "day": clinic_day(as_utc(row.starts_at)).isoformat(),
            "time": clock(row.starts_at),
            "minutes": row.minutes,
            "patient": name if shown else None,
            "reason": row.reason if shown else None,
            "video": row.video,
        })
    return requests


def _coming_up(session: Session, doctor: User, shown: date, today: date) -> list[dict]:
    """Booked patients on the other days, so a booking is seen without paging to its day."""
    rows = session.execute(
        select(Appointment, User.name).join(User, User.id == Appointment.patient_id)
        .where(Appointment.doctor_id == doctor.id, Appointment.status == "booked",
               Appointment.starts_at >= day_start(today))
        .order_by(Appointment.starts_at)).all()
    days: dict[date, list[dict]] = {}
    for row, name in rows:
        day = clinic_day(as_utc(row.starts_at))
        if day != shown:
            days.setdefault(day, []).append({
                "time": clock(row.starts_at),
                "patient": name if has_consent(session, row.patient_id) else None})
    return [{"day": day.isoformat(), "count": len(booked), "first": booked[:COMING_UP_NAMES]}
            for day, booked in days.items()]


def doctor_day(factory: sessionmaker[Session], doctor: User, day: date | None) -> dict:
    """One doctor's own appointments on one day, and how many times are still free."""
    today = clinic_day()
    day = day or today
    with factory.begin() as session:
        hours = session.get(DoctorHours, doctor.id)
        rows = session.execute(
            select(Appointment, User.name, User.oidc_subject)
            .join(User, User.id == Appointment.patient_id)
            .where(Appointment.doctor_id == doctor.id, Appointment.status != "cancelled",
                   Appointment.starts_at >= day_start(day),
                   Appointment.starts_at < day_start(day + timedelta(days=1)))
            .order_by(Appointment.starts_at)).all()
        progress = progress_of(session, [row for row, _, _ in rows])
        in_room = patients_in_room(session, [row.id for row, _, _ in rows])
        now = datetime.now(timezone.utc)
        appointments = []
        for row, name, account in rows:
            # The time stays blocked, but a withdrawn consent hides everything about the patient.
            shown, state = has_consent(session, row.patient_id), progress[row.id]
            appointments.append({
                "id": str(row.id),
                "time": clock(row.starts_at),
                "minutes": row.minutes,
                "started": as_utc(row.starts_at) <= now,
                "patient": name if shown else None,
                "reason": row.reason if shown else None,
                "status": state["status"],
                "video": row.video,
                "can_join": shown and video_open(row, state["status"]),
                "in_room": shown and row.id in in_room,
                "booked_via": row.booked_via,
                "has_account": account is not None,
                # Without an account no form will come, so the doctor fills it in.
                "can_start": bool(shown and account is None and day == today
                                  and state["status"] in ("booked", "no_show")),
                "intake_id": state["intake_id"] if shown else None,
                "token": state["token"] if shown else None,
            })
        free = len(_free(hours, day, _taken(session, [doctor.id], day, day)[doctor.id])
                   ) if hours else 0
        audit(session, doctor.id, "appointment.day")
        return {
            "day": day.isoformat(),
            "today": today.isoformat(),
            "hours": _hours_view(hours),
            "day_off": bool(hours and day.isoformat() in hours.days_off),
            "free": free,
            "appointments": appointments,
            "coming_up": _coming_up(session, doctor, day, today),
            "requests": _requests(session, doctor),
        }


def save_hours(factory: sessionmaker[Session], doctor: User, data: dict) -> dict:
    """Bookings that were already made stay as they are."""
    with factory.begin() as session:
        hours = session.scalar(select(DoctorHours).where(DoctorHours.doctor_id == doctor.id)
                               .with_for_update())
        if hours is None:
            hours = DoctorHours(doctor_id=doctor.id, days_off=[])
            session.add(hours)
        for field, value in data.items():
            setattr(hours, field, value)
        audit(session, doctor.id, "hours.save")
        session.flush()
        return _hours_view(hours)


def set_day_off(factory: sessionmaker[Session], doctor: User, day: date, off: bool) -> dict:
    with factory.begin() as session:
        hours = session.scalar(select(DoctorHours).where(DoctorHours.doctor_id == doctor.id)
                               .with_for_update())
        if hours is not None:
            today = clinic_day().isoformat()
            kept = {d for d in hours.days_off if d >= today and d != day.isoformat()}
            hours.days_off = sorted(kept | ({day.isoformat()} if off else set()))
            audit(session, doctor.id, "hours.day_off" if off else "hours.day_on", day)
    if hours is None:
        raise HTTPException(409, "Please save your hours first.")
    return {"day": day.isoformat(), "day_off": off}


def _answer(session: Session, row: Appointment, step: str,
            reason: str | None) -> tuple[int, str] | None:
    if row.status != "requested":  # a double click on Accept is fine
        return None if step == "accept" else (
            409, "This booking was already accepted. Cancel it instead.")
    if step == "reject":
        row.status, row.cancelled_by, row.clinic_reason = "cancelled", "rejected", reason
        return None
    if step != "accept":
        return 409, "Accept or reject this booking first."
    if as_utc(row.starts_at) <= datetime.now(timezone.utc):
        return 409, "The time of this request has passed."
    if not has_consent(session, row.patient_id):
        return 409, "The patient has withdrawn consent, so this booking cannot be accepted."
    row.status = "booked"
    return None


def mark(factory: sessionmaker[Session], doctor: User, appointment_id: uuid.UUID,
         step: str, reason: str | None = None) -> dict:
    """step is accept or reject for a request, and done, no_show, cancel or booked for a booking.

    "booked" undoes a wrong click. The reason is optional and the patient can read it.
    """
    problem, status = None, None
    with factory.begin() as session:
        row = _locked(session, appointment_id)
        if row is None or row.doctor_id != doctor.id:
            problem = NOT_FOUND
        elif row.status == "cancelled":
            problem = None if step in ("cancel", "reject") else (
                409, "This appointment was cancelled.")
        elif step in ("accept", "reject") or row.status == "requested":
            problem = _answer(session, row, step, reason)
        elif progress_of(session, [row])[row.id]["intake_id"]:
            problem = (409, "This patient is already under Today's patients. Please use that page.")
        elif step == "no_show" and as_utc(row.starts_at) > datetime.now(timezone.utc):
            problem = (409, "This appointment has not started yet.")
        elif step == "cancel":
            row.status, row.cancelled_by, row.clinic_reason = "cancelled", "clinic", reason
        else:
            row.status = step
        if not problem:
            session.flush()
            status = progress_of(session, [row])[row.id]["status"]
        audit(session, doctor.id, f"appointment.{step}", appointment_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return {"id": str(appointment_id), "status": status}
