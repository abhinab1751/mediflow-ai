import { CONFIG } from './config.js';
import { questionsToAsk } from './brief.js';
import { buildNote } from './handover.js';
import { readReport } from './reportText.js';
import { RULES_VERSION, checkSafetyLocal, urgentMessage } from './safety.js';

const STORE_KEY = 'mediflow_demo_state_v1';

const DISCLAIMER =
  'Educational information from the sources shown. It is not individual medical advice. Talk to a doctor about your own situation.';
const DRAFT_NOTICE =
  'AI-generated draft. Not medical advice or a diagnosis. A clinician must review it.';

const WORKFLOW_MESSAGES = {
  started: 'Your information is being prepared for clinician review.',
  researching: 'Your information is being prepared for clinician review.',
  drafting: 'Your information is being prepared for clinician review.',
  awaiting_review: 'Your information is waiting for a clinician to review it.',
  approved: 'A clinician has reviewed your information.',
  rejected: 'A clinician has reviewed your information.',
};

const SOURCES = [
  {
    id: 'src-fluids',
    title: 'Fluids and rest during a mild illness (synthetic test document)',
    publisher: 'MediFlow synthetic test fixtures',
    url: 'https://example.test/mediflow/synthetic/fluids-and-rest',
    published_on: '2026-12-01',
    retrieved_on: '2026-12-10',
    licence: 'Written for this project. Not medical information.',
    category: 'education',
    version: '1.0',
    sections: [
      {
        chunk_id: 'chk-fluids-1',
        section: 'Drinking enough fluids',
        text: 'People who feel unwell often find it easier to stay hydrated by drinking small amounts of fluid regularly. Water, clear soup and diluted juice are common choices.',
      },
      {
        chunk_id: 'chk-fluids-2',
        section: 'Resting',
        text: 'Many people feel better when they rest and avoid strenuous activity while they recover from a mild illness.',
      },
      {
        chunk_id: 'chk-fluids-3',
        section: 'When to ask for advice',
        text: 'Anyone who is worried, whose symptoms get worse, or whose symptoms last longer than expected should talk to a doctor or a pharmacist.',
      },
    ],
  },
  {
    id: 'src-sleep',
    title: 'Healthy sleep habits (synthetic test document)',
    publisher: 'MediFlow synthetic test fixtures',
    url: 'https://example.test/mediflow/synthetic/sleep-habits',
    published_on: '2026-12-01',
    retrieved_on: '2026-12-10',
    licence: 'Written for this project. Not medical information.',
    category: 'education',
    version: '1.0',
    sections: [
      {
        chunk_id: 'chk-sleep-1',
        section: 'A regular routine',
        text: 'Going to bed and waking up at about the same time every day helps many people sleep better at night.',
      },
      {
        chunk_id: 'chk-sleep-2',
        section: 'The bedroom',
        text: 'A dark, quiet and comfortable bedroom supports good sleep.',
      },
      {
        chunk_id: 'chk-sleep-3',
        section: 'Evening habits',
        text: 'Limiting screen use before bed and avoiding caffeine late in the day are common suggestions for people who have trouble falling asleep.',
      },
    ],
  },
  {
    id: 'src-handwash',
    title: 'Hand washing basics (synthetic test document)',
    publisher: 'MediFlow synthetic test fixtures',
    url: 'https://example.test/mediflow/synthetic/hand-washing',
    published_on: '2026-12-01',
    retrieved_on: '2026-12-10',
    licence: 'Written for this project. Not medical information.',
    category: 'education',
    version: '1.0',
    sections: [
      {
        chunk_id: 'chk-hand-1',
        section: 'When to wash your hands',
        text: 'People are usually advised to wash their hands before preparing food, before eating, after using the toilet, and after coughing or sneezing into their hands.',
      },
      {
        chunk_id: 'chk-hand-2',
        section: 'How to wash your hands',
        text: 'Wet your hands with clean water, apply soap, and rub all surfaces of your hands together for about twenty seconds. Rinse well under running water and dry with a clean towel.',
      },
      {
        chunk_id: 'chk-hand-3',
        section: 'When soap and water are not available',
        text: 'An alcohol-based hand rub can be used as a short-term alternative when hands are not visibly dirty.',
      },
    ],
  },
];

function stripSections(source) {
  const rest = { ...source };
  delete rest.sections;
  return rest;
}

function nowMinusHours(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function initialState() {
  return {
    consent: { granted: true, notice_version: CONFIG.noticeVersion },
    intakes: [
      {
        id: '9f3c12a0-4d1e-4b78-9c31-000000000001',
        patient: 'patient_demo',
        age_years: 32,
        duration_days: 4,
        main_concern: 'Mild sore throat and tired feeling since the weekend. Drinking water helps briefly.',
        warning_signs: [],
        flags: [],
        escalated: false,
        rules_version: RULES_VERSION,
        submitted_at: nowMinusHours(3),
        workflow_status: 'awaiting_review',
        completed_at: null,
      },
      {
        id: '9f3c12a0-4d1e-4b78-9c31-000000000002',
        patient: 'patient_demo',
        age_years: 29,
        duration_days: 10,
        main_concern: 'Difficulty falling asleep on weeknights, often waking up feeling unrefreshed.',
        warning_signs: [],
        flags: [],
        escalated: false,
        rules_version: RULES_VERSION,
        submitted_at: nowMinusHours(28),
        workflow_status: 'approved',
        completed_at: nowMinusHours(22),
      },
    ],
    drafts: [
      {
        draft_id: '7d11aa10-0000-4000-8000-000000000101',
        intake_id: '9f3c12a0-4d1e-4b78-9c31-000000000001',
        version: 1,
        ai_generated: true,
        review_status: 'pending_review',
        notice: DRAFT_NOTICE,
        model_id: 'demo/synthetic-summary',
        prompt_version: '1.0',
        created_at: nowMinusHours(2.8),
        content: {
          summary:
            '32-year-old patient reports a mild sore throat and fatigue for 4 days. No warning signs were selected or detected.',
          points: [
            { statement: 'Patient age reported as 32 years.', source: 'age_years' },
            { statement: 'Symptoms have lasted 4 days.', source: 'duration_days' },
            { statement: 'Reports mild sore throat and feeling tired; water provides brief relief.', source: 'main_concern' },
            { statement: 'No warning signs were reported.', source: 'warning_signs' },
          ],
          uncertainties: [
            'Temperature and presence of fever were not reported.',
            'No medication or allergy history is collected in this intake.',
          ],
        },
        final_content: null,
        research: {
          evidence_found: true,
          disclaimer: DISCLAIMER,
          knowledge_base_version: 'demo-fixtures',
          results: [
            {
              rank: 1,
              score: 2.84,
              coverage: 0.72,
              section: 'Drinking enough fluids',
              passage: SOURCES[0].sections[0].text,
              chunk_id: 'chk-fluids-1',
              source: stripSections(SOURCES[0]),
            },
            {
              rank: 2,
              score: 2.12,
              coverage: 0.58,
              section: 'Resting',
              passage: SOURCES[0].sections[1].text,
              chunk_id: 'chk-fluids-2',
              source: stripSections(SOURCES[0]),
            },
          ],
        },
        history: [],
      },
      {
        draft_id: '7d11aa10-0000-4000-8000-000000000102',
        intake_id: '9f3c12a0-4d1e-4b78-9c31-000000000002',
        version: 1,
        ai_generated: true,
        review_status: 'approved',
        notice: DRAFT_NOTICE,
        model_id: 'demo/synthetic-summary',
        prompt_version: '1.0',
        created_at: nowMinusHours(27.5),
        content: {
          summary:
            '29-year-old patient reports trouble falling asleep on weeknights for 10 days with non-restorative sleep. No warning signs reported.',
          points: [
            { statement: 'Patient age reported as 29 years.', source: 'age_years' },
            { statement: 'Duration reported as 10 days.', source: 'duration_days' },
            { statement: 'Difficulty initiating sleep on weeknights and waking unrefreshed.', source: 'main_concern' },
          ],
          uncertainties: ['Caffeine timing and screen habits before bed were not included.'],
        },
        final_content: {
          summary:
            '29-year-old patient reports trouble falling asleep on weeknights for 10 days with non-restorative sleep. No warning signs reported.',
          points: [
            { statement: 'Patient age reported as 29 years.', source: 'age_years' },
            { statement: 'Duration reported as 10 days.', source: 'duration_days' },
            { statement: 'Difficulty initiating sleep on weeknights and waking unrefreshed.', source: 'main_concern' },
          ],
          uncertainties: ['Caffeine timing and screen habits before bed were not included.'],
        },
        research: {
          evidence_found: true,
          disclaimer: DISCLAIMER,
          knowledge_base_version: 'demo-fixtures',
          results: [
            {
              rank: 1,
              score: 3.11,
              coverage: 0.81,
              section: 'A regular routine',
              passage: SOURCES[1].sections[0].text,
              chunk_id: 'chk-sleep-1',
              source: stripSections(SOURCES[1]),
            },
          ],
        },
        history: [
          {
            action: 'approve',
            by: 'clinician_demo',
            comment: 'Accurate summary grounded in intake details.',
            patient_note:
              'Thank you for the details. Please note when you go to bed and wake up for one week, and bring that to your next visit.',
            draft_version: 1,
            edited: false,
            at: nowMinusHours(22),
          },
        ],
      },
    ],
  };
}

function noHandover() {
  const err = new Error('No handover note was sent for this intake.');
  err.status = 404;
  return err;
}

function handoverView(intake) {
  const h = intake.handover;
  return {
    handover_id: h.id,
    intake_id: intake.id,
    status: h.arrived_at ? 'arrived' : h.seen_at ? 'seen' : 'waiting',
    sent_at: h.sent_at,
    seen_at: h.seen_at || null,
    arrived_at: h.arrived_at || null,
    facts_added_at: h.facts_added_at || null,
    facts_added_after_seen: Boolean(h.seen_at && h.facts_added_at > h.seen_at),
    note: buildNote(intake, h.facts),
  };
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  const seeded = initialState();
  save(seeded);
  return seeded;
}

function save(state) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function makeId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

// The newest note a clinician wrote for the patient. The internal comment is never included.
function clinicianNote(state, intakeId) {
  const notes = state.drafts
    .filter((d) => d.intake_id === intakeId)
    .flatMap((d) => d.history || [])
    .filter((h) => h.patient_note)
    .sort((a, b) => new Date(b.at) - new Date(a.at));
  return notes.length ? { text: notes[0].patient_note, written_at: notes[0].at } : null;
}

// Like the server: numbers start again every day, and an intake keeps the number it got.
function giveTokens(state) {
  const today = new Date().toDateString();
  const missing = state.intakes
    .filter((i) => !i.visit && new Date(i.submitted_at).toDateString() === today)
    .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
  for (const intake of missing) {
    const used = state.intakes.filter((i) => i.visit?.day === today).map((i) => i.visit.token);
    intake.visit = { day: today, token: Math.max(0, ...used) + 1 };
  }
}

function localDay(at) {
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function visitStatus(visit) {
  if (visit?.done_at) return 'done';
  return visit?.called_at ? 'with_doctor' : 'waiting';
}

function patientVisit(intake) {
  if (intake.visit?.day !== new Date().toDateString()) return null;
  return {
    token: intake.visit.token,
    status: visitStatus(intake.visit),
    arrived: Boolean(intake.handover?.arrived_at),
  };
}

function visitError(message) {
  const err = new Error(message);
  err.status = 409;
  return err;
}

/** The demo patient uses the consent page. A patient whom reception added has their own yes. */
const shown = (state, deskId) =>
  deskId ? !state.intakes.some((i) => i.desk_id === deskId && i.hidden) : state.consent.granted;

export const demoStore = {
  getConsent: () => load().consent,

  setConsent(granted) {
    const state = load();
    state.consent = { granted: Boolean(granted), notice_version: CONFIG.noticeVersion };
    save(state);
    return state.consent;
  },

  /** The forms of the demo patient. */
  listIntakes() {
    return this.allIntakes().filter((i) => !i.desk_id);
  },

  isShown: (deskId) => shown(load(), deskId),

  allIntakes() {
    const state = load();
    return state.intakes.map((r) => ({
      id: r.id,
      desk_id: r.desk_id || null,
      main_concern: r.main_concern,
      age_years: r.age_years,
      duration_days: r.duration_days,
      escalated: r.escalated,
      submitted_at: r.submitted_at,
      workflow_status: r.workflow_status,
      clinician_note: clinicianNote(state, r.id),
      visit: patientVisit(r),
    }));
  },

  getIntake(intakeId) {
    const state = load();
    const r = state.intakes.find((x) => x.id === intakeId);
    if (!r) throw new Error('Intake not found.');
    return { ...r, clinician_note: clinicianNote(state, intakeId), visit: patientVisit(r) };
  },

  submitIntake(intake, username = 'patient_demo') {
    const state = load();
    const safety = checkSafetyLocal(intake);
    if (!safety.escalate && !state.consent.granted) {
      const err = new Error('Consent is required. Please grant consent in Privacy & Consent.');
      err.status = 403;
      throw err;
    }
    const id = makeId('int');
    const submittedAt = new Date().toISOString();
    const record = {
      id,
      patient: username,
      age_years: Number(intake.age_years),
      duration_days: Number(intake.duration_days),
      main_concern: intake.main_concern.trim(),
      warning_signs: [...(intake.warning_signs || [])],
      pregnancy_status: intake.pregnancy_status || null,
      flags: safety.flags,
      escalated: safety.escalate,
      rules_version: safety.rules_version,
      submitted_at: submittedAt,
      workflow_status: safety.escalate ? 'urgent_stopped' : 'awaiting_review',
      completed_at: safety.escalate ? submittedAt : null,
      // Like the live API: no note is sent without consent.
      handover:
        safety.escalate && state.consent.granted
          ? { id: makeId('hnd'), sent_at: submittedAt, facts: {} }
          : null,
    };
    state.intakes.unshift(record);
    giveTokens(state);

    if (!safety.escalate) {
      const draftId = makeId('drf');
      const researchHits = this.searchKnowledge(record.main_concern, 2).results;
      state.drafts.unshift({
        draft_id: draftId,
        intake_id: id,
        version: 1,
        ai_generated: true,
        review_status: 'pending_review',
        notice: DRAFT_NOTICE,
        model_id: 'demo/synthetic-summary',
        prompt_version: '1.0',
        created_at: submittedAt,
        content: {
          summary: `${record.age_years}-year-old patient reports a concern lasting ${record.duration_days} day(s): "${record.main_concern.slice(0, 140)}". No warning signs detected.`,
          points: [
            { statement: `Patient age reported as ${record.age_years} years.`, source: 'age_years' },
            { statement: `Reported duration: ${record.duration_days} day(s).`, source: 'duration_days' },
            { statement: record.main_concern.slice(0, 220), source: 'main_concern' },
            { statement: 'No warning signs reported.', source: 'warning_signs' },
          ],
          uncertainties: ['Additional clinical context must be gathered by a qualified clinician.'],
        },
        final_content: null,
        research: {
          evidence_found: researchHits.length > 0,
          disclaimer: DISCLAIMER,
          knowledge_base_version: 'demo-fixtures',
          results: researchHits,
        },
        history: [],
      });
    }
    save(state);
    return { ...safety, intake_id: id };
  },

  getWorkflow(intakeId) {
    const r = load().intakes.find((x) => x.id === intakeId);
    if (!r) throw new Error('Workflow not found.');
    return {
      status: r.workflow_status,
      message:
        r.workflow_status === 'urgent_stopped'
          ? urgentMessage(r.flags)
          : WORKFLOW_MESSAGES[r.workflow_status] || '',
      started_at: r.submitted_at,
      completed_at: r.completed_at,
    };
  },

  listDrafts(intakeId) {
    return load()
      .drafts.filter((d) => d.intake_id === intakeId)
      .map((d) => ({
        draft_id: d.draft_id,
        intake_id: d.intake_id,
        version: d.version,
        ai_generated: true,
        review_status: d.review_status,
        notice: d.notice,
        model_id: d.model_id,
        created_at: d.created_at,
      }));
  },

  hideDeskPatient(deskId, hidden) {
    const state = load();
    state.intakes.filter((i) => i.desk_id === deskId).forEach((i) => Object.assign(i, { hidden }));
    save(state);
  },

  lastDeskVisit(booking) {
    const last = load().intakes.find((i) => i.desk_id === booking.desk_id); // the newest is first
    return {
      last: last ? { ...last.asked, age_years: last.age_years, day: localDay(last.submitted_at) } : null,
    };
  },

  /** The doctor fills in the form. booking: from demoAppointments.deskBooking. */
  startDeskVisit(booking, form, clinician = 'clinician_demo') {
    const safety = checkSafetyLocal(form);
    if (booking.intake_id) return { intake_id: booking.intake_id, ...safety }; // a double click
    const state = load();
    const now = new Date().toISOString();
    const id = makeId('int');
    state.intakes.unshift({
      id,
      desk_id: booking.desk_id,
      phone: booking.phone,
      patient: booking.patient,
      asked: { allergies: form.allergies, medicines: form.medicines, conditions: form.conditions },
      age_years: form.age_years,
      duration_days: form.duration_days,
      main_concern: form.main_concern,
      warning_signs: form.warning_signs,
      pregnancy_status: form.pregnancy_status,
      flags: safety.flags,
      escalated: safety.escalate,
      rules_version: safety.rules_version,
      submitted_at: now,
      // The patient is already in the room, so nobody has to wait for them.
      handover: safety.escalate
        ? { id: makeId('hnd'), sent_at: now, seen_at: now, arrived_at: now, facts: {} }
        : null,
    });
    giveTokens(state);
    Object.assign(state.intakes[0].visit, { called_at: now, called_by: clinician });
    save(state);
    return { intake_id: id, ...safety };
  },

  getReviewQueue() {
    const state = load();
    if (!state.consent.granted) return [];
    return state.drafts
      .filter((d) => d.review_status === 'pending_review')
      .map((d) => {
        const intake = state.intakes.find((i) => i.id === d.intake_id);
        return {
          draft_id: d.draft_id,
          intake_id: d.intake_id,
          version: d.version,
          queued_at: d.created_at,
          age_years: intake ? intake.age_years : 0,
          main_concern_preview: intake ? intake.main_concern.slice(0, 80) : '',
        };
      });
  },

  getAllReviewedCount() {
    return load().drafts.filter((d) => d.review_status === 'approved' || d.review_status === 'rejected').length;
  },

  getReviewHistory() {
    const state = load();
    const items = [];
    for (const draft of state.drafts) {
      const intake = state.intakes.find((i) => i.id === draft.intake_id);
      for (const h of draft.history || []) {
        items.push({
          draft_id: draft.draft_id,
          intake_id: draft.intake_id,
          version: h.draft_version || draft.version,
          action: h.action,
          review_status: draft.review_status,
          by: h.by,
          comment: h.comment,
          patient_note: h.patient_note || null,
          edited: Boolean(h.edited),
          reviewed_at: h.at,
          age_years: intake ? intake.age_years : 0,
          main_concern_preview: intake ? intake.main_concern.slice(0, 80) : '',
        });
      }
    }
    return items.sort((a, b) => new Date(b.reviewed_at) - new Date(a.reviewed_at));
  },

  listReports() {
    return load().reports || [];
  },

  analyzeReport(payload, username = 'patient_demo') {
    const state = load();
    if (!state.consent.granted) {
      const err = new Error('Consent is required before uploading reports.');
      err.status = 403;
      throw err;
    }
    const safety = checkSafetyLocal({
      main_concern: `${payload.title}\n${payload.raw_text}`,
      warning_signs: [],
    });
    const read = readReport(payload.raw_text);
    const { medications: meds, flagged_values: flagged, key_findings: findings } = read;
    const row = {
      report_id: makeId('rpt'),
      order_id: payload.order_id || null,
      patient: username,
      document_type: payload.document_type || 'lab_report',
      title: payload.title,
      filename: payload.filename || null,
      report_date: payload.report_date || null,
      raw_text: payload.raw_text,
      summary: {
        overview: `Patient uploaded a ${(payload.document_type || 'lab_report').replace('_', ' ')} titled '${payload.title}'. Extracted ${findings.length} note(s), ${meds.length} medication line(s), and ${flagged.length} flagged item(s).`,
        key_findings: findings,
        medications: meds,
        flagged_values: flagged,
        flagged_text: read.flagged_text,
        questions_for_clinic: [
          flagged.length
            ? 'Verify flagged values against reference ranges and prior results.'
            : 'Clarify symptom timeline and whether follow-up testing is needed.',
          ...(meds.length ? ['Confirm adherence, timing, and potential medication interactions.'] : []),
        ],
        uncertainties: [
          'Text was extracted automatically and must be checked against the original document.',
        ],
      },
      summary_source: 'deterministic_fallback',
      model_id: 'demo/rule-extractor-v0.1',
      ai_generated: true,
      notice:
        'AI-extracted preview. Please confirm this matches your document before sending to the clinic. Not medical advice or a diagnosis.',
      safety_escalated: safety.escalate,
      safety_flags: safety.flags,
      status: 'pending_confirmation',
      patient_note: null,
      reviewed_by: null,
      clinician_comment: null,
      created_at: new Date().toISOString(),
      confirmed_at: null,
      reviewed_at: null,
    };
    state.reports = [row, ...(state.reports || [])];
    save(state);
    return { ...row, safety };
  },

  confirmReport(reportId, patientNote) {
    const state = load();
    const row = (state.reports || []).find((r) => r.report_id === reportId);
    if (!row) throw new Error('Report not found.');
    row.status = 'submitted_for_review';
    row.patient_note = patientNote ? patientNote.trim() : null;
    row.confirmed_at = new Date().toISOString();
    const note = checkSafetyLocal({ main_concern: patientNote, warning_signs: [] });
    if (note.escalate) {
      row.safety_escalated = true;
      row.safety_flags = [...new Set([...row.safety_flags, ...note.flags])].sort();
    }
    save(state);
    return { ...row, note_safety: note };
  },

  listClinicReports() {
    const state = load();
    if (!state.consent.granted) return [];
    return (state.reports || []).filter((r) => r.status !== 'pending_confirmation');
  },

  decideReport(reportId, status, comment, clinician = 'clinician_demo') {
    const state = load();
    const row = (state.reports || []).find((r) => r.report_id === reportId);
    if (!row) throw new Error('Report not found.');
    row.status = status;
    row.reviewed_by = clinician;
    row.clinician_comment = comment ? comment.trim() : null;
    row.reviewed_at = new Date().toISOString();
    save(state);
    return { ...row };
  },

  listToday(clinician = 'clinician_demo') {
    const state = load();
    giveTokens(state);
    save(state);
    const today = new Date().toDateString();
    const dayAgo = Date.now() - 24 * 3600 * 1000;
    const group = (p) =>
      ({ done: 3, with_doctor: 1, waiting: p.urgent ? 0 : 2 })[p.status];
    return state.intakes
      .filter(
        (i) =>
          shown(state, i.desk_id) &&
          (new Date(i.submitted_at).toDateString() === today ||
            (i.escalated && !i.visit?.done_at && new Date(i.submitted_at).getTime() >= dayAgo)),
      )
      .map((i) => {
        const draft = state.drafts.find((d) => d.intake_id === i.id);
        return {
          intake_id: i.id,
          token: i.visit?.token ?? null,
          from_earlier_day: Boolean(i.visit && i.visit.day !== today),
          status: visitStatus(i.visit),
          urgent: i.escalated,
          patient: i.patient,
          age_years: i.age_years,
          main_concern: i.main_concern,
          duration_days: i.duration_days,
          pregnancy_status: i.pregnancy_status || null,
          safety_flags: i.flags,
          // Demo mode has no AI check, so it must not look like one said "clear".
          ai_check: i.escalated ? 'not_needed' : i.desk_id ? 'not_used' : 'demo',
          submitted_at: i.submitted_at,
          called_at: i.visit?.called_at || null,
          called_by: i.visit?.called_by || null,
          called_by_me: i.visit?.called_by === clinician,
          done_at: i.visit?.done_at || null,
          draft_id: draft?.draft_id || null,
          draft_status: draft?.review_status || null,
        };
      })
      .sort((a, b) => group(a) - group(b) || a.submitted_at.localeCompare(b.submitted_at));
  },

  getBrief(intakeId) {
    const state = load();
    const intake = state.intakes.find((i) => i.id === intakeId);
    if (!intake) throw new Error('Patient not found.');
    if (!shown(state, intake.desk_id)) {
      throw visitError('The patient has withdrawn consent, so this brief cannot be opened.');
    }
    const draft = state.drafts.find((d) => d.intake_id === intakeId);
    const note = buildNote(intake, intake.handover?.facts || {});
    const reports = (state.reports || [])
      .filter((r) => !intake.desk_id && r.patient === intake.patient && r.status !== 'pending_confirmation')
      .sort((a, b) => b.confirmed_at.localeCompare(a.confirmed_at))
      .map((r) => ({
        report_id: r.report_id,
        title: r.title,
        document_type: r.document_type,
        report_date: r.report_date,
        sent_at: r.confirmed_at,
        status: r.status,
        patient_note: r.patient_note,
        safety_flags: r.safety_flags,
        flagged_values: r.summary.flagged_values,
        flagged_text: r.summary.flagged_text || [],
        medications: r.summary.medications,
      }));
    const past = state.intakes
      .filter(
        (i) =>
          i.desk_id === intake.desk_id &&
          i.patient === intake.patient &&
          i.id !== intakeId &&
          i.submitted_at <= intake.submitted_at,
      )
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
      .map((i) => ({
        intake_id: i.id,
        submitted_at: i.submitted_at,
        main_concern: i.main_concern,
        urgent: i.escalated,
        clinician_note: clinicianNote(state, i.id)?.text || null,
      }));
    return {
      intake_id: intakeId,
      patient: intake.patient,
      token: intake.visit?.token ?? null,
      status: visitStatus(intake.visit),
      urgent: intake.escalated,
      desk: intake.desk_id ? { phone: intake.phone, ...intake.asked } : null,
      desk_id: intake.desk_id || null,
      ai_check: intake.escalated ? 'not_needed' : intake.desk_id ? 'not_used' : 'demo',
      submitted_at: intake.submitted_at,
      note,
      questions: questionsToAsk(
        note,
        reports.some((r) => r.medications.length > 0),
        past.length > 0,
        Boolean(intake.desk_id),
      ),
      reports: reports.slice(0, 5),
      reports_total: reports.length,
      past_visits: past.slice(0, 5),
      past_visits_total: past.length,
      draft_id: draft?.draft_id || null,
      draft_status: draft?.review_status || null,
    };
  },

  movePatient(intakeId, step, clinician = 'clinician_demo') {
    const state = load();
    const visit = state.intakes.find((i) => i.id === intakeId)?.visit;
    if (!visit) throw new Error('Patient not found.');
    const now = new Date().toISOString();
    if (step === 'call') {
      if (visit.done_at || (visit.called_at && visit.called_by !== clinician)) {
        throw visitError('Another doctor has already called or finished this patient.');
      }
      visit.called_at ||= now;
      visit.called_by = clinician;
    } else if (step === 'done') {
      visit.done_at ||= now;
    } else {
      visit.called_at = visit.called_by = visit.done_at = null;
    }
    save(state);
    return { intake_id: intakeId, status: visitStatus(visit) };
  },

  getHandover(intakeId) {
    const intake = load().intakes.find((i) => i.id === intakeId);
    if (!intake?.handover) throw noHandover();
    return handoverView(intake);
  },

  addHandoverFacts(intakeId, facts) {
    const state = load();
    const intake = state.intakes.find((i) => i.id === intakeId);
    if (!intake?.handover) throw noHandover();
    Object.assign(intake.handover.facts, facts);
    intake.handover.facts_added_at = new Date().toISOString();
    save(state);
    return handoverView(intake);
  },

  listHandovers() {
    const state = load();
    const order = { waiting: 0, seen: 1, arrived: 2 };
    return state.intakes
      .filter((i) => i.handover && shown(state, i.desk_id))
      .map((i) => ({ ...handoverView(i), patient: i.patient }))
      .sort(
        (a, b) => order[a.status] - order[b.status] || a.sent_at.localeCompare(b.sent_at),
      );
  },

  markHandover(handoverId, step) {
    const state = load();
    const intake = state.intakes.find((i) => i.handover?.id === handoverId);
    if (!intake) throw noHandover();
    const now = new Date().toISOString();
    intake.handover.seen_at ||= now;
    if (step === 'arrived') intake.handover.arrived_at ||= now;
    save(state);
    return handoverView(intake);
  },

  getEscalatedIntakes() {
    const state = load();
    return state.intakes
      .filter((i) => i.escalated && shown(state, i.desk_id))
      .map((i) => ({
        intake_id: i.id,
        patient: i.patient,
        age_years: i.age_years,
        duration_days: i.duration_days,
        main_concern: i.main_concern,
        warning_signs: i.warning_signs,
        pregnancy_status: i.pregnancy_status,
        safety_flags: i.flags,
        safety_rules_version: i.rules_version,
        submitted_at: i.submitted_at,
      }));
  },

  getReviewDetail(draftId) {
    const state = load();
    const draft = state.drafts.find((d) => d.draft_id === draftId);
    if (!draft) throw new Error('Draft not found.');
    const intake = state.intakes.find((i) => i.id === draft.intake_id);
    if (!state.consent.granted) {
      const err = new Error('The patient has withdrawn consent, so this draft cannot be reviewed.');
      err.status = 409;
      throw err;
    }
    return {
      draft: {
        draft_id: draft.draft_id,
        intake_id: draft.intake_id,
        version: draft.version,
        ai_generated: true,
        review_status: draft.review_status,
        notice: draft.notice,
        model_id: draft.model_id,
        prompt_version: draft.prompt_version,
        created_at: draft.created_at,
        content: draft.content,
        final_content: draft.final_content,
      },
      patient_input: {
        patient: intake.patient,
        age_years: intake.age_years,
        main_concern: intake.main_concern,
        duration_days: intake.duration_days,
        warning_signs: intake.warning_signs,
        pregnancy_status: intake.pregnancy_status,
        safety_flags: intake.flags,
        safety_rules_version: intake.rules_version,
        submitted_at: intake.submitted_at,
      },
      research: draft.research,
      history: draft.history,
    };
  },

  decideDraft(
    draftId,
    action,
    comment,
    editedContent,
    clinician = 'clinician_demo',
    patientNote = '',
  ) {
    const state = load();
    const draft = state.drafts.find((d) => d.draft_id === draftId);
    if (!draft) throw new Error('Draft not found.');
    if (draft.review_status !== 'pending_review') {
      const err = new Error('This draft has already been reviewed or replaced by a newer one.');
      err.status = 409;
      throw err;
    }
    const status = action === 'approve' ? 'approved' : 'rejected';
    draft.review_status = status;
    draft.final_content = action === 'approve' ? editedContent || draft.content : null;
    draft.history.push({
      action,
      by: clinician,
      comment: comment || null,
      patient_note: (patientNote || '').trim() || null,
      draft_version: draft.version,
      edited: Boolean(editedContent),
      at: new Date().toISOString(),
    });
    const intake = state.intakes.find((i) => i.id === draft.intake_id);
    if (intake) {
      intake.workflow_status = status;
      intake.completed_at = new Date().toISOString();
    }
    save(state);
    return { draft_id: draft.draft_id, version: draft.version, review_status: status };
  },

  getSources() {
    return {
      knowledge_base_version: 'demo-fixtures',
      disclaimer: DISCLAIMER,
      sources: SOURCES.map(stripSections),
    };
  },

  searchKnowledge(query, limit = 5) {
    const terms = String(query || '')
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length >= 3);
    const hits = [];
    for (const src of SOURCES) {
      for (const sec of src.sections) {
        const hay = `${src.title} ${sec.section} ${sec.text}`.toLowerCase();
        let score = 0;
        let matched = 0;
        for (const t of terms) {
          if (hay.includes(t)) {
            matched += 1;
            score += hay.split(t).length - 1;
          }
        }
        if (score > 0) {
          hits.push({
            score,
            coverage: terms.length ? Number((matched / terms.length).toFixed(2)) : 0,
            passage: sec.text,
            section: sec.section,
            chunk_id: sec.chunk_id,
            source: stripSections(src),
          });
        }
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const results = hits.slice(0, limit).map((h, i) => ({ rank: i + 1, ...h }));
    return {
      evidence_found: results.length > 0,
      message: results.length ? null : 'No adequate evidence was found in the approved sources.',
      disclaimer: DISCLAIMER,
      knowledge_base_version: 'demo-fixtures',
      results,
    };
  },
};
