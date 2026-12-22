import hashlib

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import KnowledgeChunk, KnowledgeSource
from knowledge_base.retrieval.bm25 import BM25Index

DISCLAIMER = ("Educational information from the sources shown. It is not individual "
              "medical advice. Talk to a doctor about your own situation.")
NO_EVIDENCE = "No adequate evidence was found in the approved sources."


def knowledge_base_version(session: Session) -> str:
    """Changes whenever the set of approved documents changes."""
    rows = session.execute(select(KnowledgeSource.id, KnowledgeSource.version)
                           .where(KnowledgeSource.status == "approved")).all()
    if not rows:
        return "empty"
    text = ",".join(sorted(f"{i}:{v}" for i, v in rows))
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def source_view(source: KnowledgeSource) -> dict:
    return {"id": str(source.id), "title": source.title, "publisher": source.publisher,
            "url": source.url, "published_on": source.published_on,
            "retrieved_on": source.retrieved_on, "licence": source.licence,
            "category": source.category, "version": source.version}


def search(factory: sessionmaker[Session], query: str, limit: int = 5) -> dict:
    with factory() as session:
        rows = session.execute(
            select(KnowledgeChunk, KnowledgeSource)
            .join(KnowledgeSource, KnowledgeSource.id == KnowledgeChunk.source_id)
            .where(KnowledgeSource.status == "approved")).all()
        by_key = {str(chunk.id): (chunk, source) for chunk, source in rows}
        index = BM25Index([(key, f"{chunk.section or ''} {chunk.text}")
                           for key, (chunk, _) in by_key.items()])
        results = []
        for rank, (key, score, coverage) in enumerate(index.search(query, limit), start=1):
            chunk, source = by_key[key]
            results.append({"rank": rank, "score": round(score, 3), "coverage": round(coverage, 2),
                            "passage": chunk.text, "section": chunk.section,
                            "chunk_id": key, "source": source_view(source)})
        return {"evidence_found": bool(results),
                "message": None if results else NO_EVIDENCE,
                "disclaimer": DISCLAIMER,
                "knowledge_base_version": knowledge_base_version(session),
                "results": results}
