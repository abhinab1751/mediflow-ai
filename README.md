<div align="center">

# MediFlow AI

**A hospital platform where AI agents do the paperwork, and a doctor makes every medical decision.**

[![checks](https://github.com/abhinab1751/mediflow-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/abhinab1751/mediflow-ai/actions/workflows/ci.yml)
![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?logo=langgraph&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-20232A?logo=react)
![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs)

[What it does](#what-it-does) · [How the agents work](#how-the-agents-work-together) · [How the AI is kept safe](#how-the-ai-is-kept-safe) · [Try the demo](#try-the-demo-in-two-minutes) · [Full setup](#full-setup)

https://github.com/user-attachments/assets/670cfd4b-b0f3-46d8-bbbd-f617452f2a56

**The 2-minute demo**, with sound and captions. The AI answers in it were recorded from a real run.

</div>

> **Made-up data only.** MediFlow is a test project, not a medical device. No clinician has reviewed its
> safety rules. Do not use it for real patients.

## The idea

Doctors lose time to forms, reports and discharge letters. AI can write those quickly, but in a hospital
one invented sentence is dangerous. So MediFlow gives the AI narrow jobs and checks its work with ordinary code:

- **Urgent words never wait for AI.** Fixed rules read every message first, in English, Hindi and Hinglish.
- **The AI can raise an alarm but never cancel one.**
- **AI text is compared with the record.** A sentence that does not match is left out or replaced.
- **A doctor signs.** The AI never diagnoses or prescribes. Summaries of a patient's record, prescriptions
  and discharge papers reach the patient only after a doctor approves them.

## What it does

### Patients write in their own words, and emergencies are caught first

"Mujhe seene mein dard hai" means "my chest hurts". The patient sees emergency advice at once, in the same
language. A question about a medicine goes to a doctor, because the assistant never gives medical advice.

<img src="docs/images/patient-chat.webp" alt="Patient chat: a medicine question is sent to a doctor, and a Hinglish message about chest pain gets emergency advice" width="900">

### Doctors see who needs them first

Urgent patients go to the top. One page holds the queue, messages, test results and AI summaries that wait
for a decision.

<img src="docs/images/doctor-today.webp" alt="Doctor's page with an urgent patient at the top of the queue" width="900">

### Video visits, with the notes beside the call

A patient can see the doctor from home. While they talk, the call shrinks to a corner, so the doctor can read the
notes and write the prescription. Picture and sound are encrypted and never pass through the MediFlow server, which
records nothing. The room opens 15 minutes before the appointment and closes when the visit is done.

<img src="docs/images/video-visit.webp" alt="Doctor's page with the patient notes open and the video call in the corner" width="900">

### AI summaries that show what they left out

Each sentence is checked against the facts it came from. The doctor also reads what is missing.

<img src="docs/images/ai-summary.webp" alt="Example of an AI summary for the doctor, with a list of facts that are not in the summary" width="900">

### A 3D hospital that shows the free beds

Anyone can walk through six wards in the browser. When reception gives a bed to a patient, its curtain
closes. Visitors never see who is in a bed.

<img src="docs/images/ward-tour.gif" alt="Moving picture: a walk from outside the hospital, through the entrance, to the wards" width="720">

### Discharge papers, signed by a doctor and explained in Hindi

AI drafts one part, "What happened in the hospital". Medicines, tests and the next visit are copied from the
record. The doctor corrects and signs.

<img src="docs/images/discharge-papers.webp" alt="Lower half of signed discharge papers: medicine times and next visit in English and Hindi, and the doctor's signature" width="720">

### Nothing gets forgotten

<table>
  <tr>
    <td width="50%"><img src="docs/images/patient-home.webp" alt="Patient's home page offering three free times for the next visit"></td>
    <td width="50%"><img src="docs/images/whats-stuck.webp" alt="What's stuck page, sorted by who should act: reception, doctors or patients"></td>
  </tr>
  <tr>
    <td>The follow-up agent offers free times when a doctor asked the patient to come back.</td>
    <td>"What's stuck" shows everything that waits too long, and whose turn it is.</td>
  </tr>
</table>

**Also built:** appointments, prescriptions with allergy and interaction warnings, test orders, health check-ups,
reminder emails, online payment in Razorpay test mode, a reception desk for walk-in patients, and an admin page
for staff and prices.

## How the agents work together

A health form runs through a [LangGraph](orchestration/graph.py) workflow. It is saved in PostgreSQL, so it can
wait days for a doctor and carry on after a restart.

```mermaid
flowchart TD
    form([Patient sends the health form]) --> rules[Fixed safety rules]
    rules --> second[AI second check<br/>can only add an alert]
    second --> urgent{Urgent?}
    urgent -- yes --> stop[Emergency advice, note to the hospital<br/>The workflow stops here]
    urgent -- no --> research[Research agent<br/>approved sources, with citations]
    research --> draft[Summary agent<br/>writes a draft]
    draft --> guard[Guard in fixed code<br/>blocks diagnosis, treatment, reassurance<br/>and invented numbers]
    guard -- not usable, one more try --> draft
    guard -- passed --> doctor{{Doctor reviews}}
    doctor -- approve or reject --> note([Patient reads the doctor's note<br/>not the AI draft])

    classDef ai fill:#dbeafe,stroke:#2563eb,color:#111827
    classDef human fill:#dcfce7,stroke:#16a34a,color:#111827
    classDef danger fill:#fee2e2,stroke:#dc2626,color:#111827
    class second,research,draft ai
    class doctor human
    class stop danger
```

Blue steps use AI. The green step is a person.

| Agent | Its one job | What keeps it honest |
|---|---|---|
| [Safety check](agents/safety) | Finds warning signs that the fixed rules missed | Can only add an alert. If the AI does not answer, the patient is told that a check did not run |
| [Research](agents/medical_research) | Sums up approved health documents for the doctor | Must cite passages that were really found (BM25 search). No evidence, no AI call |
| [Clinical summary](agents/clinical_summary) | Turns the health form into a draft | Blocked if it adds a diagnosis, treatment, reassurance or a new number |
| [Report reader](agents/report_summary) | Pulls findings and medicines out of a PDF or text | A value or medicine that is not in the report rejects the AI's answer. The patient confirms the result before the clinic gets it |
| [Patient summary](agents/patient_summary) | Gives the doctor the record in a few sentences | Every sentence names its facts and is compared with them |
| [Doctor's notes](agents/doctor_notes) | Sorts short notes into a prescription form | Copies words only. Strengths, doses and days are read by fixed code |
| [Patient replies](agents/patient_replies) | Works out what a message is about | Never writes to the patient. Fixed code offers times, and the patient confirms |
| [Discharge](agents/discharge) | Drafts what happened during the stay | A sentence that does not match, or leaves something out, is replaced by the record's own words. A doctor signs |
| [Follow-up](agents/follow_up) | Makes sure patients come back when asked | Uses fixed rules and no AI model |

All AI calls go through [one gateway](backend/app/services/llm_gateway.py) with time limits, retries, a daily limit
and logs that never contain the prompt or the answer. The models are set in `.env`. OpenRouter is
asked first, and Groq answers when OpenRouter is at its limit, down or gives no answer. Groq takes part in the
safety check only after it was tested and `SAFETY_AI_ALLOW_GROQ` is on.

## How the AI is kept safe

The [safety lab](safety_lab) scores the rules and the AI on made-up messages, including misspelled Hinglish.
The unseen messages were not used to write the rules, so they are the fairer test:

| Unseen messages | Fixed rules only | Rules and AI together |
|---|---|---|
| Emergencies caught | 9 of 24 | **24 of 24** |
| Pregnancy emergencies caught | 2 of 14 | **14 of 14** |
| False alarms on harmless messages | 0 of 17 | 1 of 17 |

This is why there are two layers. The rules are instant and still work when the AI is down. The AI understands
wordings that nobody wrote a rule for.

**What these numbers do not show.** The sets are small, the same author wrote the messages and the rules, and
the AI was run once on one free model. Serious injuries are weaker: the rules alone catch 5 of 13, and the
AI has not been scored on them. Every missed message is listed in the [safety report](docs/safety-report.md).

`python -m safety_lab` runs in GitHub Actions on every pull request, next to more than 1,100 automatic tests,
and fails when the fixed rules get worse.

Privacy and access:

- **Four roles** (patient, doctor, reception, admin) through Keycloak. Reception never sees the reason for a visit.
- **Consent** is checked before a patient's record is used, and an **audit log** records who did what.
- **Patient text is treated as data.** Prompts mark it as such, and AI answers must fit a strict shape.

## Built with

| Part | Tools |
|---|---|
| Server | Python, FastAPI, SQLAlchemy, Alembic, Pydantic |
| Agents | LangGraph with a PostgreSQL checkpointer, OpenRouter with Groq as backup, BM25 search |
| Web app | React, Vite, Tailwind CSS, Three.js, WebRTC |
| Accounts | Keycloak (OpenID Connect with PKCE), optional Google sign-in |
| Data and checks | PostgreSQL, Docker Compose, pytest, GitHub Actions |

```
agents/          one folder for each agent: prompts, answer checks, fixed rules
orchestration/   the LangGraph workflow
backend/         API, services, database, tests
frontend/        web app and the 3D hospital
knowledge_base/  approved documents and search
safety_lab/      made-up test messages and scores
```

## Try the demo in two minutes

No account, database or AI key needed. You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/abhinab1751/mediflow-ai.git
cd mediflow-ai/frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173, choose **Sign in**, pick a role and press the **Demo** button. All people are made
up, and what you type stays in your browser. The demo has no AI: it uses the fixed rules and example texts.

Things to try:

1. As the **patient**, open **Write to the clinic** and send `mujhe seene mein dard hai`.
2. As the **clinician**, find that message on **Today's patients**.
3. As **reception**, open **Beds**, give a bed to a patient, then choose **See the walk-through**.

## Full setup

For macOS or Linux, with Python 3.13, Node.js 20 or newer and Docker.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

In `.env`, set `POSTGRES_PASSWORD` and `KEYCLOAK_ADMIN_PASSWORD` (12 characters or more). For AI drafts, also set
`OPENROUTER_API_KEY` and `OPENROUTER_MODEL`, and `GROQ_API_KEY` if you want a backup. Then:

```bash
python -m scripts.setup_login    # the first time, and after changing Google or SMTP in .env
docker compose up -d             # PostgreSQL, Keycloak and a test inbox
alembic upgrade head
uvicorn backend.app.main:app --reload
```

Start the web app in a second terminal with `npm install` and `npm run dev` in `frontend`. Run the checks with
`pytest` and `python -m safety_lab`.

The [guide](docs/guide.md) explains accounts, reminders, beds, discharge papers, payments and limits.

## Going online

See [Going online](docs/guide.md#going-online) in the guide.

## Honest limits

- Safety rules and wording are placeholders until a qualified clinician reviews them.
- It is not online and has never been used with real patients.
- Payments use Razorpay test mode only, so no real money moves.
- The AI text filter understands English only.
