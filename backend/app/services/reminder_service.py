"""Reminder emails for appointments, follow-ups, check-ups, tests and medicines. No AI takes part.

An email never says what it is about: the patient signs in to read that. Nothing here waits or
runs by itself. scripts/send_reminders.py calls send_due every few minutes.
"""

import json
import smtplib
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from backend.app.core.config import get_settings
from backend.app.models import (
    Appointment, CheckupBooking, PatientProfile, Prescription, ReminderEmail, ReminderSettings,
    TestOrder, User)
from backend.app.schemas.reminder import ReminderSettingsIn
from backend.app.services import mail_service
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clinic_zone
from backend.app.services.appointment_service import progress_of
from backend.app.services.follow_up_service import not_booked
from backend.app.services.keycloak_service import Keycloak
from backend.app.services.lab_service import waiting_for_result

# The web app reads this same file, so its page shows the same times.
CATALOG = json.loads((Path(__file__).parents[1] / "catalog/reminders.json")
                     .read_text(encoding="utf-8"))
MEDICINE_TIMES = {frequency: [time.fromisoformat(at) for at in times]
                  for frequency, times in CATALOG["medicine_times"].items()}
EVENING = time(18)  # on the day before an appointment or a check-up
EARLIEST = time(7)  # no appointment reminder earlier than this in the morning
BEFORE = timedelta(hours=2)
TEST_TIME, TEST_END = time(9), time(21)
FOLLOW_UP_TIME, FOLLOW_UP_END = time(10), time(21)
MEDICINE_LATE = timedelta(hours=1)  # later than this, a reminder could lead to a double dose
DOCTOR_LATE = timedelta(days=1)
LONGEST = timedelta(days=1)  # no reminder is sent later than this after its time
MAX_MEDICINE_DAYS = 90
KINDS = tuple(ReminderSettingsIn.model_fields)


@dataclass(frozen=True)
class Reminder:
    patient_id: uuid.UUID
    kind: str  # one of KINDS
    key: str
    due: datetime
    until: datetime  # not sent any more from this moment on


@dataclass
class Letter:
    """All reminders that one patient should get now. They share one email."""

    patient_id: uuid.UUID
    account_id: str
    language: str
    keys: list[str]


def _at(day: date, clock_time: time) -> datetime:
    return datetime.combine(day, clock_time, clinic_zone()).astimezone(timezone.utc)


def _visits(session: Session, first: datetime, last: datetime) -> Iterator[tuple[Reminder, datetime]]:
    def coming(model):
        return list(session.scalars(select(model).where(
            model.status == "booked", model.starts_at > first,
            model.starts_at < last + timedelta(days=2))))

    def evening(row, name: str) -> Reminder:
        day = clinic_day(as_utc(row.starts_at))
        return Reminder(row.patient_id, "appointments", f"{name}:{row.id}:evening",
                        _at(day - timedelta(days=1), EVENING), _at(day, time.min))

    appointments = coming(Appointment)
    progress = progress_of(session, appointments)
    for row in appointments:
        if progress[row.id]["status"] != "booked":  # the patient is already at the clinic
            continue
        start = as_utc(row.starts_at)
        yield evening(row, "appointment"), row.created_at
        yield Reminder(row.patient_id, "appointments", f"appointment:{row.id}:soon",
                       max(start - BEFORE, _at(clinic_day(start), EARLIEST)), start), row.created_at
    for row in coming(CheckupBooking):  # always in the morning, and often on an empty stomach
        yield evening(row, "checkup"), row.created_at


def _tests(session: Session, first: datetime, last: datetime) -> Iterator[tuple[Reminder, datetime]]:
    orders = waiting_for_result(session, list(session.scalars(select(TestOrder).where(
        TestOrder.due_day.between(clinic_day(first) - timedelta(days=1),
                                  clinic_day(last) + timedelta(days=1))
        | TestOrder.remind_day.between(clinic_day(first), clinic_day(last))
        | (TestOrder.reminded_at >= first)))))
    for order in orders:
        for name, days in (("before", -1), ("today", 0), ("late", 1)):
            day = order.due_day + timedelta(days=days)
            yield Reminder(order.patient_id, "tests", f"test:{order.id}:{name}",
                           _at(day, TEST_TIME), _at(day, TEST_END)), order.created_at
        if order.remind_day:  # the patient asked the assistant for this day
            yield Reminder(order.patient_id, "tests", f"test:{order.id}:patient:{order.remind_day}",
                           _at(order.remind_day, TEST_TIME),
                           _at(order.remind_day, TEST_END)), order.remind_asked_at
        if order.reminded_at:  # the doctor pressed "Send this reminder"
            at = as_utc(order.reminded_at)
            yield Reminder(order.patient_id, "tests", f"test:{order.id}:doctor:{at.timestamp():.0f}",
                           at, at + DOCTOR_LATE), at


def _follow_ups(session: Session) -> Iterator[tuple[Reminder, datetime]]:
    """When the patient can choose a time, and once more on the day the doctor asked for."""
    for row in not_booked(session):
        days = {max(row.plan.offer_day, row.asked_day + timedelta(days=1)), row.plan.due_day}
        for day in days:
            yield Reminder(row.patient_id, "appointments", f"follow_up:{row.id}:{day}",
                           _at(day, FOLLOW_UP_TIME), _at(day, FOLLOW_UP_END)), row.signed_at


def _medicines(session: Session, first: datetime,
               last: datetime) -> Iterator[tuple[Reminder, datetime]]:
    days = [clinic_day(first) + timedelta(days=n)
            for n in range((clinic_day(last) - clinic_day(first)).days + 1)]
    for row in session.scalars(select(Prescription).where(
            Prescription.cancelled_at.is_(None),
            Prescription.signed_at > first - timedelta(days=MAX_MEDICINE_DAYS))):
        signed = as_utc(row.signed_at)
        for medicine in row.content["medicines"]:
            end = signed + timedelta(days=medicine["days"])
            for day in days:
                since = (day - clinic_day(signed)).days
                if medicine["frequency"] == "weekly" and (
                        since % 7 or not 0 < since < medicine["days"]):
                    continue  # the doctor explains the first dose
                for clock_time in MEDICINE_TIMES[medicine["frequency"]]:
                    at = _at(day, clock_time)
                    if at < end:
                        # One key for all medicines of this time, so they share one reminder.
                        yield Reminder(row.patient_id, "medicines", f"medicine:{day}T{clock_time:%H:%M}",
                                       at, at + MEDICINE_LATE), signed


def planned(session: Session, first: datetime, last: datetime) -> list[Reminder]:
    """Every reminder with a time from first up to last, soonest first.

    One whose time had already passed when it was booked, ordered or signed is left out.
    """
    made_at = (*_visits(session, first, last), *_follow_ups(session),
               *_tests(session, first, last), *_medicines(session, first, last))
    found = {reminder for reminder, made in made_at
             if first <= reminder.due <= last and as_utc(made) <= reminder.due < reminder.until}
    return sorted(found, key=lambda r: (r.due, r.key))


def wanted(session: Session, reminders: list[Reminder]) -> list[tuple[Reminder, User]]:
    """Without patients who have no account, withdrew consent or turned these emails off."""
    allowed: dict[uuid.UUID, tuple[User | None, set[str]]] = {}
    for patient_id in {r.patient_id for r in reminders}:
        user, row = session.get(User, patient_id), session.get(ReminderSettings, patient_id)
        ok = (user.oidc_subject and user.is_active and user.role == "patient"
              and has_consent(session, patient_id))
        allowed[patient_id] = (user, {k for k in KINDS if row is None or getattr(row, k)}
                               if ok else set())
    return [(r, allowed[r.patient_id][0]) for r in reminders if r.kind in allowed[r.patient_id][1]]


def _letters(session: Session, now: datetime) -> list[Letter]:
    due = [r for r in planned(session, now - LONGEST, now) if now < r.until]
    sent = {(row.patient_id, row.key) for row in session.scalars(
        select(ReminderEmail).where(ReminderEmail.patient_id.in_({r.patient_id for r in due}),
                                    ReminderEmail.key.in_({r.key for r in due})))}
    letters: dict[uuid.UUID, Letter] = {}
    for reminder, user in wanted(session, due):
        if (user.id, reminder.key) in sent:
            continue
        if user.id not in letters:
            profile = session.get(PatientProfile, user.id)
            language = profile.language if profile else ""
            letters[user.id] = Letter(user.id, user.oidc_subject,
                                      language if language in CATALOG["email"] else "English", [])
        letters[user.id].keys.append(reminder.key)
    return list(letters.values())


def _claim(factory: sessionmaker[Session], letter: Letter) -> bool:
    """Written down before sending, so two runs at once can never both send it."""
    try:
        with factory.begin() as session:
            session.add_all(ReminderEmail(patient_id=letter.patient_id, key=key)
                            for key in letter.keys)
            audit(session, None, "reminder.email", letter.patient_id)
    except IntegrityError:
        return False
    return True


def _release(factory: sessionmaker[Session], letter: Letter) -> None:
    with factory.begin() as session:
        session.execute(delete(ReminderEmail).where(
            ReminderEmail.patient_id == letter.patient_id, ReminderEmail.key.in_(letter.keys)))
        audit(session, None, "reminder.email", letter.patient_id, "failed")


def _try_later(problem: smtplib.SMTPRecipientsRefused | smtplib.SMTPNotSupportedError) -> bool:
    """Codes below 500 mean: not now. The others mean that this address does not work."""
    codes = getattr(problem, "recipients", {}).values()
    return any(code < 500 for code, _ in codes)


def send_due(factory: sessionmaker[Session], keycloak: Keycloak, now: datetime | None = None,
             connect: Callable[[], smtplib.SMTP] = mail_service.connect) -> dict[str, int]:
    """Sends what is due now and was not sent before. Raises when the mail server stops working:
    what was refused is then tried again on the next run."""
    with factory.begin() as session:
        letters = _letters(session, now or datetime.now(timezone.utc))
    # Keycloak owns the email addresses. Asking now means that a changed one is used at once.
    addressed = [(letter, keycloak.confirmed_email(letter.account_id)) for letter in letters]
    result = {"sent": 0, "no_email": sum(not email for _, email in addressed), "refused": 0}
    addressed = [(letter, email) for letter, email in addressed if email]
    if not addressed:
        return result
    link = f"{get_settings().web_app_url.rstrip('/')}/patient"
    with connect() as server:
        for letter, email in addressed:
            if not _claim(factory, letter):
                continue
            words = CATALOG["email"][letter.language]
            try:
                mail_service.send(server, email, words["subject"], words["body"].format(link=link))
            except (smtplib.SMTPServerDisconnected, TimeoutError):
                raise  # it may have arrived, so it is not sent again
            except (smtplib.SMTPRecipientsRefused, smtplib.SMTPNotSupportedError) as problem:
                result["refused"] += 1  # only this address, so the others still get theirs
                if _try_later(problem):
                    _release(factory, letter)
            except smtplib.SMTPException:
                _release(factory, letter)
                raise
            else:
                result["sent"] += 1
    return result


def _settings_view(row: ReminderSettings | None) -> dict:
    return {kind: getattr(row, kind) if row else True for kind in KINDS}


def my_settings(factory: sessionmaker[Session], patient: User) -> dict:
    with factory.begin() as session:
        return _settings_view(session.get(ReminderSettings, patient.id))


def save_settings(factory: sessionmaker[Session], patient: User, data: ReminderSettingsIn) -> dict:
    with factory.begin() as session:
        row = session.merge(ReminderSettings(user_id=patient.id, **data.model_dump()))
        audit(session, patient.id, "reminder.settings")
        session.flush()
        return _settings_view(row)
