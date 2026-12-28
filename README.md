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
    python -m scripts.setup_login    # first time, and after changing Google or SMTP in .env. Fills in KEYCLOAK_SERVER_SECRET
    docker compose up -d      # PostgreSQL, Keycloak and a test inbox
    alembic upgrade head
    uvicorn backend.app.main:app --reload

Then start the web app as described in `frontend/README.md`. AI drafts also need
`OPENROUTER_API_KEY` and `OPENROUTER_MODEL` in `.env`.

## Accounts
New sign-ups are always patients. An admin adds and removes doctors and reception staff, and changes
the check-up prices, on the admin page at `/admin`. The first admin signs up on the website, confirms the email,
and is then made an admin here. Use a separate account, because an admin has no patient or doctor
pages:

    python -m scripts.admin add someone@example.com

Reception staff book at `/reception` for walk-in patients and people who phone. A patient without an
account is saved only after saying yes to reception. Reception never sees the reason of a visit or
any health details.

A doctor starts the visit of a patient without an account with Start visit, under Appointments, on the
day of the appointment. The doctor asks the questions of the health form and then prints the
prescription and the test orders. No AI is used for these patients, because they only said yes to
the clinic. If such a patient signs up later, the old records do not move to the new account.

Doctors can also be added without the admin page:

    python -m scripts.doctor add someone@example.com
    python -m scripts.doctor remove someone@example.com

Emails appear in the test inbox at http://127.0.0.1:8025 until SMTP is set in `.env`.

## Environment variables
See `.env.example`.

## Current limitations
Safety rules and wording are placeholders until a qualified clinician reviews them.
