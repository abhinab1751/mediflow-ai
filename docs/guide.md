# MediFlow guide

How each part works, and the commands to run it. Install MediFlow first with the steps in the [README](../README.md#full-setup).
Run every command here in the main folder, with `.venv` active.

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

## Reminder emails
Patients get an email about appointments, check-ups, tests and medicines. It only says that there is a
reminder: the patient signs in to read it. Ordinary code sends them, no AI. Keep this running in its
own terminal. While it is stopped, no reminders are sent:

    python -m scripts.send_reminders --watch

To see what is planned, and to test one without waiting for its time:

    python -m scripts.send_reminders --list
    python -m scripts.send_reminders --at "2026-12-31 08:00"

- Appointments: at 18:00 the evening before, and 2 hours before. Check-ups: the evening before.
- Follow-ups: at 10:00 when the patient can choose a time, and once more on the day the doctor asked for.
- Tests: at 09:00 on the day before the last day, on that day and one day late, until a result comes
  in. Also when the doctor sends a reminder.
- Medicines: at the times in `backend/app/catalog/reminders.json`. None for "one time only" and "only
  when needed".

Once the website is hosted, let a scheduler run the command without `--watch` every 5 minutes.
Patients turn the emails off under Your profile. Patients without an account get none.

## The follow-up agent and "What's stuck"
When a doctor writes "Come back after N days" on a prescription, `agents/follow_up/agent.py` follows it up.
It uses fixed rules, not an AI model.

1. From 7 days before that day, the patient sees up to three free times on the home page. They are never
   earlier than the doctor asked. Nothing is booked until the patient says yes.
2. If nothing is booked 3 days before, reception gets a call to make. For a patient without an account,
   or when no time can be booked online, reception gets it at once.
3. It stops when the visit is booked, the doctor has seen the patient again, or 30 days have passed.

What's stuck shows doctors and reception everything that waits too long, and who should act: bookings
without an answer, unread results, reports, messages and AI summaries, late tests, missed visits and
follow-ups. It never names a test or an illness. The rules are in
`backend/app/services/stuck_service.py`.

## Beds and the walk-through
Everybody can walk through the wards at `/beds` and see which beds are free, without signing in. The
server sends only free, taken or cleaning for each bed, never who is in it.

1. Reception gives a free bed to a patient under Beds, and chooses the doctor who looks after them.
2. The curtain around that bed closes in the walk-through within a few seconds.
3. When the patient moves or goes home, the bed must be cleaned. It is free again when reception says so.

The wards and the number of beds are in `backend/app/catalog/wards.json`. Every ward there gets its own
room. Before you take a ward or a bed out of that file, nobody may be in it. No AI takes part.

## Discharge papers

Under **Hospital patients** a doctor sees everyone in a bed, and who went home in the last 30 days.

1. The doctor writes short notes about the stay.
2. **Write a draft with AI** writes the part "What happened in the hospital" from the notes, the
   diagnosis and the tests. The AI never gets the patient's name. Each sentence is compared with the
   record. One that does not match, or leaves something out, is replaced by the plain words of the
   record. The line under the draft says how many facts are in the record's own words.
3. The medicines, tests and next visit are copied from the record. No AI writes them.
4. The doctor corrects everything and signs. Only then can the patient see and print the papers, under
   **Discharge papers**, also with the main parts in Hindi or Hinglish.

If the record changed while the doctor was reading, signing is refused and the page shows the new
record. Signed papers are never edited: the doctor cancels them with a reason and signs new ones.
Reception sees only whether the papers are signed. A patient who went home without papers shows up
under "What's stuck". Without an AI key the draft is made from the record, without AI.

## The assistant for patients
Patients write in their own words under Write to the clinic, in English, Hindi or Hinglish.

1. The fixed safety rules look first. Urgent words show the emergency advice at once, without any AI.
2. The AI only says what the message is about and which day the patient wants. When
   it does not answer, the fixed words in `agents/patient_replies/words.json` are used.
3. Ordinary code offers free times or a new test reminder. Nothing changes until the patient confirms.
4. A health message goes to the doctors, under Patient messages. The assistant gives no advice, and
   every sentence that a patient reads is a fixed one or was written by a doctor.

Only health messages are saved, not the rest of the chat. Reception gets a list of patients who missed
a visit or a test, without the reason or the name of the test.

## Online payment for check-ups
Patients can pay for a booked check-up through Razorpay in test mode. No real money moves, and a live key
is ignored. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env`. Without them, patients pay at the
clinic.

1. The server makes the order. The amount comes from the booking, never from the page.
2. The patient pays in Razorpay's own window, so card details never reach MediFlow. Razorpay gets no
   patient name and no health details from MediFlow.
3. The server checks the signature and then asks Razorpay itself whether the money arrived.
4. When the patient or the clinic cancels, the full amount goes back. A refund that fails stays due and
   is tried again when the patient opens the page.

## Start testing with fresh data
Stop the server and the reminders. The first command only shows what would go. The second one saves a
backup in `mediflow-backups` in your home folder, asks once, and then deletes. Accounts, profiles,
hours, prices, labs and the knowledge library stay. Both refuse to run for a website that is online.

    python -m scripts.clear_test_data
    python -m scripts.clear_test_data --delete

## Two AI services
With a `GROQ_API_KEY` in `.env`, two AI services stand behind every AI task. `AI_FIRST` says which one is
asked first. The other one is asked when the first is at its limit, is down or gives no answer. A service
that is at its limit or cannot be reached goes to the back of the line for a minute, or for as long as it asks,
up to 10 minutes. `LLM_DAILY_REQUEST_BUDGET` counts for each service. Every saved draft names the model that
really wrote it. Patient text then goes to two companies, so use made-up data only.

The safety check uses OpenRouter alone until Groq has shown that it catches as much:

    python -m safety_lab --ai --service groq
    python -m safety_lab --ai-pregnancy --service groq

This shows both services side by side. When Groq misses nothing that OpenRouter catches, set
`SAFETY_AI_ALLOW_GROQ=true`. Test again whenever you change `GROQ_MODEL`.

## Daily limits for each person
One account must not use up the AI for everybody, or fill the clinic's lists. The numbers are in
`backend/app/services/limits.py`. After 8 AI safety checks in 24 hours the fixed rules still look at
every message, and the patient reads that one of the two checks did not run. Urgent words are never
limited.

## Going online
Still made-up data only. These settings must be different from the ones on your own computer:

- `APP_ENV=production`, `WEB_APP_URL=https://...` and `OIDC_ISSUER=https://.../realms/mediflow`. The
  server does not start online without https.
- New, long values for `POSTGRES_PASSWORD` and `KEYCLOAK_ADMIN_PASSWORD`, and a real `SMTP_...`.
- Keycloak: `docker-compose.yml` runs it with `start-dev`, which is only for development. Online it
  needs `start`, its own database and https. Import `infrastructure/keycloak/mediflow-realm.json`, then
  run `python -m scripts.setup_login` with the settings above. It allows only your website, and
  switches off `patient_demo` and `clinician_demo`, whose passwords are public.
- The website: set `VITE_API_URL` and `VITE_KEYCLOAK_URL` before `npm run build`. The host must send
  every unknown address to `index.html`.
- `python -m scripts.send_reminders` every 5 minutes, and `VIDEO_...` for video visits.
- One server process, because the daily limit of all AI requests is counted in each process.
- Backups of both databases.

## Environment variables
See [`.env.example`](../.env.example).

## Current limitations
Safety rules and wording are placeholders until a qualified clinician reviews them.
