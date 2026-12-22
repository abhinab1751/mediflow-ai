import atexit
import logging
import uuid
from collections.abc import Callable
from functools import lru_cache

from langgraph.types import Command
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.drafts import get_gateway
from backend.app.db.session import database_url
from backend.app.models import DraftSummary, WorkflowRun
from backend.app.services.accounts import audit
from orchestration.graph import GRAPH_VERSION, build_graph

logger = logging.getLogger(__name__)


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

    def start(self, intake_id: uuid.UUID) -> None:
        run_id = None
        try:
            with self.factory.begin() as session:
                run = WorkflowRun(id=uuid.uuid4(), intake_id=intake_id,
                                  status="started", graph_version=GRAPH_VERSION)
                session.add(run)
                audit(session, None, "workflow.started", run.id)
                run_id = run.id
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
