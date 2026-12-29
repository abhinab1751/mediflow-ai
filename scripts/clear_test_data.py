"""Clears the old test data on your own computer, so that testing can start fresh.

  python -m scripts.clear_test_data            shows what would go and changes nothing
  python -m scripts.clear_test_data --delete   saves a backup, asks once, then deletes

It works only on the database from docker-compose.yml, never on a website that is online.
Accounts, profiles, consents, doctors' hours, prices, labs and the knowledge library stay.
Stop the server and the reminders first.
"""

import argparse
import subprocess
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import create_engine, delete, func, inspect, select, text, union
from sqlalchemy.engine import Connection

from backend.app.core.config import Settings, get_settings
from backend.app.db.session import database_url
from backend.app.models import Base, ConsentRecord, DeskPatient, User

GOES = {
    "intake_submissions": "health forms",
    "draft_summaries": "AI drafts",
    "review_actions": "doctors' decisions on drafts",
    "patient_summaries": "AI summaries for doctors",
    "patient_messages": "summaries sent to patients",
    "research_notes": "research notes",
    "workflow_runs": "AI runs",
    "handovers": "notes to the hospital",
    "visits": "places in the clinic's list",
    "appointments": "appointments",
    "video_calls": "video rooms",
    "video_signals": "video notes",
    "checkup_bookings": "check-up bookings",
    "payments": "payments of check-ups",
    "admissions": "hospital stays",
    "bed_stays": "beds in use, so every bed is free again",
    "stay_notes": "doctors' notes about hospital stays",
    "discharge_drafts": "drafts of discharge papers",
    "discharge_papers": "discharge papers",
    "prescriptions": "prescriptions",
    "follow_up_calls": "calls about visits that were not booked",
    "test_orders": "test orders",
    "patient_reports": "reports with their files",
    "patient_concerns": "messages to the clinic",
    "reminder_emails": "list of reminders already sent",
    "audit_events": "activity log, which also starts the daily limits again",
}
STAYS = {
    "users", "consent_records", "patient_profiles", "reminder_settings", "prescribers",
    "doctor_hours", "checkup_prices", "labs", "knowledge_sources", "knowledge_chunks",
}
# These rows go too, and only for the patients whom reception added: they have no account.
WITHOUT_ACCOUNT = "desk_patients"
# LangGraph's own tables with the paused AI runs. They exist only after the first run.
CHECKPOINTS = ("checkpoints", "checkpoint_blobs", "checkpoint_writes")
BACKUPS = Path.home() / "mediflow-backups"  # outside the project, so that git never sees it


def why_not(settings: Settings) -> str | None:
    """Why this database must not be cleared, or None."""
    if settings.online:
        return "APP_ENV is not development."
    if any(urlsplit(url).hostname not in ("127.0.0.1", "localhost")
           for url in (settings.web_app_url, settings.oidc_issuer)):
        return "WEB_APP_URL or OIDC_ISSUER is not on this computer."
    if (settings.postgres_host not in ("127.0.0.1", "localhost")
            or (settings.postgres_port, settings.postgres_db) != (5433, "mediflow")):
        return "The database in .env is not the one from docker-compose.yml."
    return None


def existing(connection: Connection) -> list[str]:
    found = set(inspect(connection).get_table_names())
    return [name for name in (*GOES, *CHECKPOINTS) if name in found]


def count(connection: Connection) -> dict[str, int]:
    found = [name for name in existing(connection) if name in GOES]
    return {name: connection.scalar(select(func.count()).select_from(Base.metadata.tables[name]))
            for name in (*found, WITHOUT_ACCOUNT)}


def whose(connection: Connection) -> list[str]:
    """The patients who own something that goes, so that nobody's data goes unseen."""
    tables = [Base.metadata.tables[name] for name in GOES]
    ids = union(*(select(table.c.patient_id) for table in tables if "patient_id" in table.c))
    return sorted(connection.scalars(select(User.name).where(User.id.in_(ids))))


def clear(connection: Connection) -> None:
    """All or nothing: the caller's transaction undoes everything after an error."""
    # Do not wait forever for a server that still runs.
    connection.execute(text("SET LOCAL lock_timeout = '5s'"))
    # No CASCADE: PostgreSQL refuses when a table that stays still points at one of these.
    connection.execute(text(f"TRUNCATE {', '.join(existing(connection))}"))
    ids = list(connection.scalars(
        select(User.id).join(DeskPatient, DeskPatient.user_id == User.id)
        .where(User.oidc_subject.is_(None))))
    connection.execute(delete(ConsentRecord).where(ConsentRecord.user_id.in_(ids)))
    connection.execute(delete(DeskPatient).where(DeskPatient.user_id.in_(ids)))
    connection.execute(delete(User).where(User.id.in_(ids)))


def back_up() -> Path:
    BACKUPS.mkdir(mode=0o700, exist_ok=True)
    path = BACKUPS / f"mediflow-{datetime.now():%Y-%m-%d-%H%M%S}.dump"
    try:
        with path.open("wb") as file:
            subprocess.run(["docker", "compose", "exec", "-T", "db", "pg_dump", "-U", "mediflow",
                            "-Fc", "mediflow"], stdout=file, check=True)
        with path.open("rb") as file:  # read it back: a broken backup is no backup
            subprocess.run(["docker", "compose", "exec", "-T", "db", "pg_restore", "--list"],
                           stdin=file, stdout=subprocess.DEVNULL, check=True)
    except (OSError, subprocess.CalledProcessError):
        path.unlink(missing_ok=True)
        sys.exit("The backup did not work, so nothing was deleted. Is Docker running?")
    return path


def main() -> None:
    parser = argparse.ArgumentParser(prog="clear_test_data")
    parser.add_argument("--delete", action="store_true", help="back up, ask once, then delete")
    args = parser.parse_args()
    problem = why_not(get_settings())
    if problem:
        sys.exit(f"Stopped, and nothing was deleted. {problem}")
    engine = create_engine(database_url(), connect_args={"connect_timeout": 3})
    with engine.connect() as connection:
        rows = count(connection)
        patients = whose(connection)
    labels = {**GOES, WITHOUT_ACCOUNT: "patients without an account, added by reception"}
    print("This goes:")
    for name, number in rows.items():
        print(f"  {number:6}  {labels[name]}")
    print(f"It belongs to these patients: {', '.join(patients) or 'nobody'}")
    print("This stays: accounts, profiles, consents, doctors' hours, prices, labs and the "
          "knowledge library.")
    if not args.delete:
        print("Nothing was changed. Add --delete to clear it.")
        return
    path = back_up()
    print(f"Backup saved: {path}")
    if input("Type delete to clear the test data: ").strip().lower() != "delete":
        sys.exit("Nothing was deleted.")
    with engine.begin() as connection:
        clear(connection)
    print("Done. The test data is gone. To bring it back, stop the server and run:")
    print("docker compose exec -T db pg_restore -U mediflow -d mediflow --clean --if-exists "
          f'--single-transaction < "{path}"')


if __name__ == "__main__":
    main()
