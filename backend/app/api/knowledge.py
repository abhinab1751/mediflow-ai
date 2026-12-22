from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_user
from backend.app.db.session import get_session_factory
from backend.app.models import KnowledgeSource, User
from backend.app.services.accounts import audit
from knowledge_base.retrieval.service import (
    DISCLAIMER, knowledge_base_version, search, source_view)

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("/search")
def search_knowledge(
    q: str = Query(min_length=3, max_length=300),
    limit: int = Query(default=5, ge=1, le=10),
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    result = search(factory, q, limit)
    with factory.begin() as session:
        # The question can describe someone's health, so it is never stored.
        audit(session, user.id, "knowledge.search")
    return result


@router.get("/sources")
def approved_sources(
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    with factory() as session:
        sources = session.scalars(
            select(KnowledgeSource).where(KnowledgeSource.status == "approved")
            .order_by(KnowledgeSource.title)).all()
        return {"knowledge_base_version": knowledge_base_version(session),
                "disclaimer": DISCLAIMER, "sources": [source_view(s) for s in sources]}
