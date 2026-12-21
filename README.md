# MediFlow AI

Human-supervised, multi-agent healthcare workflow platform.

**Status:** Phase 1 (Foundation). Not a medical device; no diagnosis or prescribing.
**Data rule:** synthetic data only. Never commit secrets or real patient data.

## Setup (macOS)
    python3 -m venv .venv
    source .venv/bin/activate
    pip install -r requirements.txt
    cp .env.example .env
    pytest

## Environment variables
See `.env.example`.

## Current limitations
Configuration only: no API, OpenRouter gateway, database or agents yet.
