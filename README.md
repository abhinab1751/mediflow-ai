# MediFlow AI

Human-supervised, multi-agent healthcare workflow platform.

**Status:** Phase 1 (Foundation). Not a medical device. The AI never diagnoses or
prescribes: only a signed-in clinician can write and sign a prescription.
**Data rule:** synthetic data only. Never commit secrets or real patient data.

## Setup (macOS)
    python3 -m venv .venv
    source .venv/bin/activate
    pip install -r requirements.txt
    cp .env.example .env      # then set POSTGRES_PASSWORD and KEYCLOAK_ADMIN_PASSWORD
    pytest

## Run
    docker compose up -d      # PostgreSQL and Keycloak
    alembic upgrade head
    uvicorn backend.app.main:app --reload

Then start the web app as described in `frontend/README.md`. AI drafts also need
`OPENROUTER_API_KEY` and `OPENROUTER_MODEL` in `.env`.

## Environment variables
See `.env.example`.

## Current limitations
Safety rules and wording are placeholders until a qualified clinician reviews them.
