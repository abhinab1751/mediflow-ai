import json
from datetime import date
from pathlib import Path

from knowledge_base.ingestion.pipeline import SourceMeta, chunk, clean
from knowledge_base.retrieval.bm25 import BM25Index

FIXTURES = Path(__file__).parent / "fixtures"


def load_manifest() -> list[tuple[SourceMeta, str]]:
    """The synthetic test documents. They are NOT real medical information."""
    items = json.loads((FIXTURES / "manifest.json").read_text())
    return [(SourceMeta(title=i["title"], publisher=i["publisher"], url=i["url"],
                        licence=i["licence"], category=i["category"],
                        published_on=date.fromisoformat(i["published_on"])),
             (FIXTURES / i["file"]).read_text()) for i in items]


def load_cases(path: Path | None = None) -> list[dict]:
    return json.loads((path or FIXTURES / "eval_set.json").read_text())


def fixture_search():
    """Searches the fixtures in memory, without a database. Returns a list of titles."""
    docs, titles = [], {}
    for meta, text in load_manifest():
        for i, (section, body) in enumerate(chunk(clean(text))):
            key = f"{meta.url}#{i}"
            docs.append((key, f"{section or ''} {body}"))
            titles[key] = meta.title
    index = BM25Index(docs)
    return lambda question: list(dict.fromkeys(titles[k] for k, _, _ in index.search(question, 10)))


def evaluate(search_titles, cases: list[dict]) -> dict:
    """search_titles(question) returns the source titles found, best first."""
    answerable = [c for c in cases if c["expect"]]
    unanswerable = [c for c in cases if not c["expect"]]
    first = top3 = 0
    reciprocal = 0.0
    misses = []
    for case in answerable:
        titles = search_titles(case["question"])
        rank = titles.index(case["expect"]) + 1 if case["expect"] in titles else None
        first += rank == 1
        top3 += bool(rank and rank <= 3)
        reciprocal += 1 / rank if rank else 0
        if rank is None or rank > 3:
            misses.append(case["question"])
    false_evidence = [c["question"] for c in unanswerable if search_titles(c["question"])]
    return {
        "answerable": len(answerable), "unanswerable": len(unanswerable),
        "hit@1": first / len(answerable) if answerable else None,
        "hit@3": top3 / len(answerable) if answerable else None,
        "mrr": reciprocal / len(answerable) if answerable else None,
        "false_evidence_rate": len(false_evidence) / len(unanswerable) if unanswerable else None,
        "missed": misses, "false_evidence": false_evidence,
    }
