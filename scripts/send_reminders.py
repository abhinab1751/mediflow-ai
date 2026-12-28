"""Emails patients their reminders for appointments, check-ups, tests and medicines.

  python -m scripts.send_reminders            sends what is due now, then stops
  python -m scripts.send_reminders --watch    keeps running and looks every 5 minutes
  python -m scripts.send_reminders --list     shows the next 2 days and sends nothing
  python -m scripts.send_reminders --at "2026-12-31 08:00"    for testing: acts as if it were then

No reminder is sent twice. That includes one sent early with --at.
"""

import argparse
import smtplib
import sys
import time
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.exc import OperationalError

from backend.app.core.config import get_settings
from backend.app.db.session import get_session_factory
from backend.app.services.appointment_links import clinic_zone
from backend.app.services.keycloak_service import Keycloak
from backend.app.services.reminder_service import planned, send_due, wanted

EVERY_SECONDS = 5 * 60


def clinic_time(text: str) -> datetime:
    try:
        return datetime.strptime(text, "%Y-%m-%d %H:%M").replace(tzinfo=clinic_zone())
    except ValueError:
        raise argparse.ArgumentTypeError('write it as "2026-12-31 08:00"') from None


def show_list() -> None:
    now = datetime.now(timezone.utc)
    with get_session_factory().begin() as session:
        rows = [(r.due.astimezone(clinic_zone()), r.kind, user.username)
                for r, user in wanted(session, planned(session, now, now + timedelta(days=2)))]
    for due, kind, name in rows:
        print(f"{due:%Y-%m-%d %H:%M}  {kind:12}  {name}")
    if not rows:
        print("No reminders in the next 2 days.")


def run(at: datetime | None = None) -> str | None:
    """Sends once. Returns what went wrong, or None."""
    try:
        result = send_due(get_session_factory(), Keycloak(), at)
    except HTTPException as problem:
        return problem.detail
    except OperationalError:
        return "The database did not answer. Is Docker running? Try: docker compose up -d"
    except (OSError, smtplib.SMTPException) as problem:
        return f"The mail server did not take the emails: {problem}"
    parts = [f"{result['sent']} sent"]
    if result["no_email"]:
        parts.append(f"{result['no_email']} without a confirmed email address")
    if result["refused"]:
        parts.append(f"{result['refused']} refused by the mail server")
    print(f"{datetime.now():%H:%M}  Reminder emails: {', '.join(parts)}", flush=True)
    return None


def main() -> None:
    parser = argparse.ArgumentParser(prog="send_reminders")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--watch", action="store_true")
    mode.add_argument("--list", action="store_true")
    mode.add_argument("--at", type=clinic_time, metavar='"YYYY-MM-DD HH:MM"')
    args = parser.parse_args()
    if args.list:
        return show_list()
    if args.at and get_settings().app_env != "development":
        sys.exit("--at is only for testing. It needs APP_ENV=development.")
    if not args.watch:
        problem = run(args.at)
        sys.exit(problem)
    print("Looking for reminders every 5 minutes. Press Ctrl+C to stop.")
    try:
        while True:
            if problem := run():
                print(f"{datetime.now():%H:%M}  {problem}", flush=True)
            time.sleep(EVERY_SECONDS)
    except KeyboardInterrupt:
        print()


if __name__ == "__main__":
    main()
