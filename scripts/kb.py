"""Manage the knowledge base.

  python -m scripts.kb ingest FILE --title T --publisher P --url https://... --licence "terms"
  python -m scripts.kb list
  python -m scripts.kb approve SOURCE_ID --by "Dr Name"
  python -m scripts.kb retire SOURCE_ID
  python -m scripts.kb demo                  (loads and approves the SYNTHETIC test documents)
  python -m scripts.kb evaluate              (tests search on the synthetic documents)
  python -m scripts.kb evaluate --db FILE    (tests search on your approved sources)
"""

import argparse
import json
import sys
import uuid
from datetime import date
from pathlib import Path

from sqlalchemy import select

from backend.app.db.session import get_session_factory
from backend.app.models import KnowledgeSource
from knowledge_base.evaluation.metrics import evaluate, fixture_search, load_cases, load_manifest
from knowledge_base.ingestion.pipeline import (
    IngestionError, SourceMeta, approve, extract_text, ingest, retire)
from knowledge_base.retrieval.service import search

parser = argparse.ArgumentParser(prog="kb")
commands = parser.add_subparsers(dest="command", required=True)
add = commands.add_parser("ingest")
add.add_argument("file", type=Path)
add.add_argument("--title", required=True)
add.add_argument("--publisher", required=True)
add.add_argument("--url", required=True)
add.add_argument("--licence", required=True, help="reuse terms of the source")
add.add_argument("--category", default="education")
add.add_argument("--published-on", type=date.fromisoformat, help="YYYY-MM-DD")
commands.add_parser("list")
for name in ("approve", "retire"):
    sub = commands.add_parser(name)
    sub.add_argument("source_id", type=uuid.UUID)
    if name == "approve":
        sub.add_argument("--by", required=True, help="who reviewed and approved it")
commands.add_parser("demo")
check = commands.add_parser("evaluate")
check.add_argument("--db", type=Path, metavar="QUESTIONS_FILE")
args = parser.parse_args()
factory = get_session_factory()

try:
    if args.command == "ingest":
        meta = SourceMeta(args.title, args.publisher, args.url, args.licence,
                          args.category, args.published_on)
        result = ingest(factory, meta, extract_text(args.file))
        print(f"{'Unchanged' if result.unchanged else 'Stored'}: {result.source_id} "
              f"version {result.version}, {result.chunks} chunks, status {result.status}")
        if result.status == "pending":
            print("It is NOT searchable until someone reviews it and runs: kb approve ID --by NAME")
    elif args.command == "list":
        with factory() as session:
            for s in session.scalars(select(KnowledgeSource).order_by(KnowledgeSource.title,
                                                                     KnowledgeSource.version)):
                print(f"{s.id}  v{s.version}  {s.status:9}  {s.title}")
    elif args.command == "approve":
        approve(factory, args.source_id, args.by)
        print("Approved. It is now searchable.")
    elif args.command == "retire":
        retire(factory, args.source_id)
        print("Retired. It is no longer searchable.")
    elif args.command == "demo":
        for meta, text in load_manifest():
            result = ingest(factory, meta, text)
            if result.status == "pending":
                approve(factory, result.source_id, "demo loader")
            print(f"{meta.title}: {result.status if result.unchanged else 'approved'}")
        print("These are SYNTHETIC test documents. Retire them before using real sources.")
    elif args.command == "evaluate":
        if args.db:
            def titles(question):
                found = search(factory, question, 10)["results"]
                return list(dict.fromkeys(r["source"]["title"] for r in found))
            report = evaluate(titles, load_cases(args.db))
        else:
            report = evaluate(fixture_search(), load_cases())
        print(json.dumps(report, indent=2))
except IngestionError as exc:
    sys.exit(f"Problem: {exc}")
