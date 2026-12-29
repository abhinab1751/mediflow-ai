import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.clinical_summary.guard import check_text, new_numbers
from agents.medical_research.agent import (
    MIN_GROUNDING, PROMPT_VERSION, build_prompt, derive_queries, grounding, parse_research)
from backend.app.models import IntakeRecord, ResearchNote
from backend.app.services.accounts import audit, has_consent
from backend.app.services.llm_gateway import LLMGateway, answered_by
from knowledge_base.retrieval.service import search

MAX_PASSAGES = 4
NOTICE = ("AI-generated summary of approved reference documents. General information only, "
          "not advice about this patient.")
NO_EVIDENCE = "No adequate evidence was found in the approved sources."


def find_passages(factory: sessionmaker[Session], concern: str) -> tuple[list[dict], str]:
    best, kb_version = {}, "empty"
    for query in derive_queries(concern):
        result = search(factory, query, 3)
        kb_version = result["knowledge_base_version"]
        for hit in result["results"]:
            if hit["chunk_id"] not in best or hit["score"] > best[hit["chunk_id"]]["score"]:
                best[hit["chunk_id"]] = hit
    ranked = sorted(best.values(), key=lambda hit: -hit["score"])[:MAX_PASSAGES]
    return [{"label": f"P{i}", "chunk_id": hit["chunk_id"], "text": hit["passage"],
             "section": hit["section"], "score": hit["score"], "source": hit["source"]}
            for i, hit in enumerate(ranked, start=1)], kb_version


def check_output(output, passages: list[dict], concern: str) -> str | None:
    """Returns None when the answer is acceptable, otherwise why it is not."""
    by_label = {p["label"]: p for p in passages}
    for finding in output.findings:
        if any(label not in by_label for label in finding.cited):
            return "invalid"  # cites something that was never retrieved
        support = " ".join(f"{by_label[l]['source']['title']} {by_label[l]['section'] or ''} "
                           f"{by_label[l]['text']}" for l in finding.cited)
        if grounding(finding.statement, support) < MIN_GROUNDING:
            return "invalid"  # says something the cited passages do not
    text = " ".join([output.summary, *(f.statement for f in output.findings), *output.uncertainties])
    source = " ".join([concern, *(f"{p['source']['title']} {p['section'] or ''} {p['text']}"
                                  for p in passages)])
    return "blocked" if check_text(text, source) or new_numbers(text, source) else None


def _save(factory, intake_id, kb_version, passages, found, content, model_id, outcome):
    with factory.begin() as session:
        note = ResearchNote(
            id=uuid.uuid4(), intake_id=intake_id, kb_version=kb_version, evidence_found=found,
            content=content, retrieved_chunk_ids=[p["chunk_id"] for p in passages],
            model_id=model_id, prompt_version=PROMPT_VERSION)
        session.add(note)
        audit(session, None, "research.create", note.id, outcome)


def run_research(factory: sessionmaker[Session], gateway: LLMGateway,
                 intake_id: uuid.UUID) -> str:
    """Returns evidence, no_evidence, skipped or unusable. The AI is only asked if evidence exists."""
    with factory() as session:
        record = session.get(IntakeRecord, intake_id)
        if (record is None or record.escalated or record.patient_id is None
                or not has_consent(session, record.patient_id)):
            return "skipped"
        concern = record.main_concern

    passages, kb_version = find_passages(factory, concern)
    if not passages:
        _save(factory, intake_id, kb_version, [], False, {"message": NO_EVIDENCE}, None, "ok")
        return "no_evidence"

    raw = gateway.complete(build_prompt(concern, passages))
    try:
        output = parse_research(raw)
        problem = check_output(output, passages, concern)
    except ValueError:
        problem = "invalid"
    if problem:
        with factory.begin() as session:
            audit(session, None, "research.create", intake_id, problem)
        return "unusable"

    by_label = {p["label"]: p for p in passages}
    content = output.model_dump()
    for finding in content["findings"]:  # replace labels with full, traceable citations
        finding["citations"] = [
            {"chunk_id": by_label[l]["chunk_id"], "section": by_label[l]["section"],
             **{k: str(by_label[l]["source"][k]) for k in
                ("id", "title", "publisher", "url", "licence", "version")}}
            for l in finding.pop("cited")]
    _save(factory, intake_id, kb_version, passages, True, content, answered_by(gateway, raw), "ok")
    return "evidence"


def research_view(session: Session, intake_id: uuid.UUID) -> dict:
    note = session.scalars(select(ResearchNote).where(ResearchNote.intake_id == intake_id)
                           .order_by(ResearchNote.created_at.desc(), ResearchNote.id).limit(1)).first()
    if note is None:
        return {"status": "unavailable",
                "message": "No research summary could be prepared for this submission."}
    return {"status": "evidence" if note.evidence_found else "no_evidence",
            "ai_generated": True, "notice": NOTICE, "knowledge_base_version": note.kb_version,
            "model_id": note.model_id, "created_at": note.created_at, "content": note.content}
