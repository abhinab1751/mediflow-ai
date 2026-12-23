# Approved Knowledge Sources

Place licensed, clinician-reviewed educational documents here before ingesting them with `scripts/kb.py`:

```bash
python -m scripts.kb ingest knowledge_base/sources/<file>.md \
  --title "<Document Title>" \
  --publisher "<Official Publisher>" \
  --url "https://..." \
  --licence "<Reuse terms>"
python -m scripts.kb approve <SOURCE_ID> --by "<Clinician Name>"
```

## Governance checklist before approval
- Verified publisher and publication date
- Explicit reuse/licensing terms recorded
- Reviewed by a qualified clinician (no diagnostic or prescribing claims)
- Matches `knowledge_base/evaluation/` retrieval test cases
- Retire synthetic demo documents (`python -m scripts.kb retire <SOURCE_ID>`) before using real sources
