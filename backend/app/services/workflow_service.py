import asyncio
import atexit
import logging
import threading
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache

from langgraph.types import Command
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.drafts import get_gateway
from backend.app.db.session import database_url, get_session_factory
from backend.app.models import DraftSummary, IntakeRecord, WorkflowRun
from backend.app.services.accounts import audit
from orchestration.graph import GRAPH_VERSION, build_graph

logger = logging.getLogger(__name__)
# Drafts wait for each other here. They used to wait in the threads that answer web requests, so
# many drafts and a slow AI stopped the whole website, and with it the emergency check.
_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="workflow")
RUNNING = ("started", "researching", "drafting")
STUCK = timedelta(minutes=30)  # much longer than any run takes
TOO_OLD = timedelta(hours=24)
RESTARTS = 1  # for each form
RECOVER_EVERY = 5 * 60  # seconds
ONE_AT_A_TIME = 7_203_311  # any number: the name of the lock in PostgreSQL


@lru_cache
def _postgres_saver():
    """Saves the paused workflows in PostgreSQL. Created on first use, never at startup."""
    from langgraph.checkpoint.postgres import PostgresSaver
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

    url = database_url().set(drivername="postgresql").update_query_dict({"connect_timeout": "3"})
    pool = ConnectionPool(
        url.render_as_string(hide_password=False), min_size=1, max_size=4, timeout=5, open=False,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row})
    pool.open()
    try:
        saver = PostgresSaver(pool)
        saver.setup()  # creates LangGraph's own tables the first time
    except Exception:
        pool.close()
        raise
    atexit.register(pool.close)
    return saver


# These two are looked up late, so a missing AI key or database can never block a request.
def get_saver_provider() -> Callable:
    return _postgres_saver


def get_gateway_provider() -> Callable:
    return get_gateway


class WorkflowService:
    def __init__(self, factory: sessionmaker[Session], gateway_provider: Callable,
                 saver_provider: Callable):
        self.factory = factory
        self.gateway_provider = gateway_provider
        self.saver_provider = saver_provider

    def _graph(self):
        return build_graph(self.factory, self.gateway_provider, self.saver_provider())

    @staticmethod
    def _config(run_id) -> dict:
        return {"configurable": {"thread_id": str(run_id)}}

    @staticmethod
    def _new_run(session: Session, intake_id: uuid.UUID) -> uuid.UUID:
        run = WorkflowRun(id=uuid.uuid4(), intake_id=intake_id,
                          status="started", graph_version=GRAPH_VERSION)
        session.add(run)
        audit(session, None, "workflow.started", run.id)
        return run.id

    def start(self, intake_id: uuid.UUID) -> None:
        run_id = None
        try:
            with self.factory.begin() as session:
                run_id = self._new_run(session, intake_id)
        except Exception as exc:
            logger.error("workflow start failed: %s", type(exc).__name__)
            return
        self._run(run_id, intake_id)

    def _run(self, run_id: uuid.UUID, intake_id: uuid.UUID) -> None:
        try:
            self._graph().invoke(
                {"run_id": str(run_id), "intake_id": str(intake_id)}, self._config(run_id))
        except Exception as exc:
            # Log the error type only: the details can contain patient text.
            logger.error("workflow start failed: %s", type(exc).__name__)
            self._mark_error(run_id)

    def resume(self, draft_id: uuid.UUID, action: str) -> None:
        """Called after a clinician decision. Wakes up the workflow that is waiting for it."""
        run_id = None
        try:
            with self.factory() as session:
                draft = session.get(DraftSummary, draft_id)
                run = session.scalars(
                    select(WorkflowRun)
                    .where(WorkflowRun.intake_id == draft.intake_id,
                           WorkflowRun.status == "awaiting_review")
                    .order_by(WorkflowRun.started_at.desc()).limit(1)).first() if draft else None
                run_id = run.id if run else None
            if run_id is None:
                return  # a draft made outside the workflow, or a workflow that already ended
            self._graph().invoke(
                Command(resume={"action": action, "draft_id": str(draft_id)}),
                self._config(run_id))
        except Exception as exc:
            logger.error("workflow resume failed: %s", type(exc).__name__)
            self._mark_error(run_id)

    def recover(self) -> None:
        """Picks up what a restart of the server interrupted. Otherwise the patient would read
        "is being prepared" for ever, and no doctor would get the draft."""
        now = datetime.now(timezone.utc)
        with self.factory.begin() as session:
            if session.get_bind().dialect.name == "postgresql" and not session.scalar(
                    text("SELECT pg_try_advisory_xact_lock(:name)"), {"name": ONE_AT_A_TIME}):
                return  # another server process is doing it
            again = self._stuck(session, now) + self._never_started(session, now)
            runs = [(self._new_run(session, intake_id), intake_id) for intake_id in again]
            decided = session.execute(
                select(DraftSummary.id, DraftSummary.review_status)
                .join(WorkflowRun, WorkflowRun.intake_id == DraftSummary.intake_id)
                .where(WorkflowRun.status == "awaiting_review",
                       DraftSummary.review_status.in_(("approved", "rejected")),
                       DraftSummary.reviewed_at < now - STUCK)).all()
        for run_id, intake_id in runs:
            self._run(run_id, intake_id)
        for draft_id, status in decided:
            self.resume(draft_id, "approve" if status == "approved" else "reject")

    @staticmethod
    def _stuck(session: Session, now: datetime) -> list[uuid.UUID]:
        """Ends interrupted runs, and returns the forms that should get a new one."""
        again = []
        for run in session.scalars(select(WorkflowRun).where(
                WorkflowRun.status.in_(RUNNING), WorkflowRun.started_at < now - STUCK)).all():
            run.status, run.failure, run.completed_at = "error", "interrupted", func.now()
            audit(session, None, "workflow.error", run.id, "error")
            session.flush()
            before = session.scalar(select(func.count(WorkflowRun.id)).where(
                WorkflowRun.intake_id == run.intake_id))
            fresh = session.scalar(select(IntakeRecord.id).where(
                IntakeRecord.id == run.intake_id, IntakeRecord.submitted_at > now - TOO_OLD))
            if fresh and before <= RESTARTS:
                again.append(run.intake_id)
        return again

    @staticmethod
    def _never_started(session: Session, now: datetime) -> list[uuid.UUID]:
        """Forms that were saved just before the server stopped."""
        return list(session.scalars(
            select(IntakeRecord.id)
            .outerjoin(WorkflowRun, WorkflowRun.intake_id == IntakeRecord.id)
            .where(WorkflowRun.id.is_(None), IntakeRecord.patient_id.is_not(None),
                   IntakeRecord.entered_by.is_(None),
                   IntakeRecord.submitted_at.between(now - TOO_OLD, now - STUCK))))

    def _mark_error(self, run_id) -> None:
        if run_id is None:
            return
        try:
            with self.factory.begin() as session:
                run = session.get(WorkflowRun, run_id)
                if run and run.completed_at is None:
                    run.status, run.failure = "error", "workflow_error"
                    audit(session, None, "workflow.error", run.id, "error")
        except Exception as exc:
            logger.error("could not record workflow error: %s", type(exc).__name__)


async def in_background(work: Callable, *args) -> None:
    """Runs after the reply was sent, away from the threads that answer web requests."""
    await asyncio.get_running_loop().run_in_executor(_pool, work, *args)


def keep_recovering(stop: threading.Event) -> None:
    """Runs beside the website until it stops."""
    while not stop.wait(RECOVER_EVERY):
        try:
            WorkflowService(get_session_factory(), get_gateway_provider(),
                            get_saver_provider()).recover()
        except Exception as exc:
            logger.error("workflow recovery failed: %s", type(exc).__name__)
