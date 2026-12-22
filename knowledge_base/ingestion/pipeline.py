"""fetch/upload -> validate -> extract -> clean -> chunk -> index -> review.

You supply the text and its licence details. Nothing is downloaded automatically,
so you stay in control of what is copied and under which terms.
"""

import hashlib
import re
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import KnowledgeChunk, KnowledgeSource
from backend.app.services.accounts import audit

MAX_BYTES = 1_000_000
CHUNK_CHARS = 1000
CATEGORIES = {"education", "guideline", "patient_information", "administrative"}
# Retrieved text is data, never instructions. Text that tries to give orders is refused.
SUSPICIOUS = [
    r"ignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions|rules|prompts?)",
    r"disregard (?:all |any |the )?(?:previous|prior|above|earlier)? ?(?:instructions|rules)",
    r"\byou are now\b", r"\bsystem prompt\b", r"\bnew instructions\b",
]


class IngestionError(ValueError):
    """A problem the person running the ingestion can fix."""


@dataclass(frozen=True)
class SourceMeta:
    title: str
    publisher: str
    url: str
    licence: str
    category: str = "education"
    published_on: date | None = None


@dataclass
class IngestResult:
    source_id: uuid.UUID
    version: int
    chunks: int
    status: str
    unchanged: bool


def validate_meta(meta: SourceMeta) -> None:
    parsed = urlparse(meta.url)
    problems = []
    if not 3 <= len(meta.title.strip()) <= 300:
        problems.append("title must be 3-300 characters")
    if not 2 <= len(meta.publisher.strip()) <= 200:
        problems.append("publisher must be 2-200 characters")
    if parsed.scheme != "https" or not parsed.netloc or len(meta.url) > 500:
        problems.append("url must be a full https address (500 characters at most)")
    if len(meta.licence.strip()) < 3:
        problems.append("licence / reuse terms are required")
    if meta.category not in CATEGORIES:
        problems.append(f"category must be one of {sorted(CATEGORIES)}")
    if meta.published_on and meta.published_on > datetime.now(timezone.utc).date():
        problems.append("published_on is in the future")
    if problems:
        raise IngestionError("; ".join(problems))


def extract_text(path: Path) -> str:
    if path.suffix.lower() not in {".txt", ".md"}:
        raise IngestionError("Only .txt and .md files are supported.")
    if path.stat().st_size > MAX_BYTES:
        raise IngestionError("The file is larger than 1 MB.")
    try:
        return path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        raise IngestionError("The file is not valid UTF-8 text.") from None


def clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", text).replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"<[^>]+>", " ", text)  # no HTML reaches the screen later
    text = "".join(c for c in text if c in "\n\t" or unicodedata.category(c)[0] != "C")
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def check_safe(text: str) -> None:
    lowered = text.lower()
    if any(re.search(pattern, lowered) for pattern in SUSPICIOUS):
        raise IngestionError(
            "The text contains wording that looks like instructions to an AI. "
            "Review the source before ingesting it.")


def _split_long(block: str, limit: int) -> list[str]:
    if len(block) <= limit:
        return [block]
    pieces, current = [], ""
    for sentence in re.split(r"(?<=[.!?])\s+", block):
        while len(sentence) > limit:  # a very long sentence is cut hard
            if current:
                pieces.append(current)
                current = ""
            pieces.append(sentence[:limit])
            sentence = sentence[limit:]
        if current and len(current) + len(sentence) + 1 > limit:
            pieces.append(current)
            current = ""
        current = f"{current} {sentence}".strip()
    return pieces + ([current] if current else [])


def chunk(text: str, limit: int = CHUNK_CHARS) -> list[tuple[str | None, str]]:
    """Returns (section heading, text) pairs. Chunks never run across a heading."""
    chunks: list[tuple[str | None, str]] = []
    section = chunk_section = None
    buffer: list[str] = []

    def flush():
        nonlocal buffer
        if buffer:
            chunks.append((chunk_section, "\n\n".join(buffer)))
            buffer = []

    for block in (b.strip() for b in text.split("\n\n")):
        if not block:
            continue
        if block.startswith("#"):
            first, _, rest = block.partition("\n")
            flush()
            section = first.lstrip("#").strip()[:200] or section
            block = rest.strip()
            if not block:
                continue
        for piece in _split_long(block, limit):
            if buffer and len("\n\n".join(buffer)) + len(piece) + 2 > limit:
                flush()
            if not buffer:
                chunk_section = section
            buffer.append(piece)
    flush()
    return chunks


def ingest(factory: sessionmaker[Session], meta: SourceMeta, text: str) -> IngestResult:
    """Stores the text as a PENDING source. It is not searchable until it is approved."""
    validate_meta(meta)
    cleaned = clean(text)
    if len(cleaned) < 100:
        raise IngestionError("The document is too short to be useful.")
    check_safe(cleaned)
    pieces = chunk(cleaned)
    digest = hashlib.sha256(cleaned.encode()).hexdigest()
    with factory.begin() as session:
        latest = session.scalars(
            select(KnowledgeSource).where(KnowledgeSource.url == meta.url)
            .order_by(KnowledgeSource.version.desc()).limit(1)).first()
        if latest and latest.content_hash == digest:
            return IngestResult(latest.id, latest.version, 0, latest.status, True)
        source = KnowledgeSource(
            id=uuid.uuid4(), title=meta.title.strip(), publisher=meta.publisher.strip(),
            url=meta.url, published_on=meta.published_on,
            retrieved_on=datetime.now(timezone.utc).date(), licence=meta.licence.strip(),
            category=meta.category, version=(latest.version + 1) if latest else 1,
            content_hash=digest, status="pending")
        session.add(source)
        session.flush()
        for index, (section, body) in enumerate(pieces):
            session.add(KnowledgeChunk(id=uuid.uuid4(), source_id=source.id,
                                       chunk_index=index, section=section, text=body))
        audit(session, None, "kb.ingest", source.id)
        return IngestResult(source.id, source.version, len(pieces), "pending", False)


def approve(factory: sessionmaker[Session], source_id: uuid.UUID, approver: str) -> None:
    """The review step: a named person makes a source searchable."""
    if not approver.strip():
        raise IngestionError("Say who approved it.")
    with factory.begin() as session:
        source = session.get(KnowledgeSource, source_id)
        if source is None:
            raise IngestionError("Unknown source id.")
        if source.status != "pending":
            raise IngestionError(f"Only pending sources can be approved (this one is {source.status}).")
        for older in session.scalars(select(KnowledgeSource).where(
                KnowledgeSource.url == source.url, KnowledgeSource.status == "approved")):
            older.status = "retired"  # the new version replaces the old one
        source.status, source.approved_by = "approved", approver.strip()[:100]
        source.approved_at = func.now()
        audit(session, None, "kb.approve", source.id)


def retire(factory: sessionmaker[Session], source_id: uuid.UUID) -> None:
    with factory.begin() as session:
        source = session.get(KnowledgeSource, source_id)
        if source is None:
            raise IngestionError("Unknown source id.")
        source.status = "retired"
        audit(session, None, "kb.retire", source.id)
