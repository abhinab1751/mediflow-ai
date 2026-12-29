// Hospital stays and discharge papers in demo mode, kept in this browser. It follows the same rules
// as backend/app/services/discharge_service.py and agents/discharge. There is no AI here.
import { addDays, dayLabel } from './appointments.js';
import { wardOf } from './beds.js';
import { demoBeds } from './demoBeds.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoProfile } from './demoProfile.js';
import { demoStore } from './demoStore.js';
import { factsOf } from './demoSummary.js';
import { demoTests } from './demoTests.js';
import { listed, todayText } from './profile.js';

const KEY = 'mediflow_demo_stays_v1';
const ACCOUNT = 'demo-account'; // the person behind the Demo patient button
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DAY_MS = 86400000;
const BEFORE_DAYS = 7;
const AFTER_DAYS = 30;
const ME = 'Dr Demo Sen';
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const longDay = (day) => dayLabel(day, { day: 'numeric', month: 'short', year: 'numeric' });

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) return saved;
  } catch {
    // start with nothing
  }
  return { left: [], notes: [], removed: [], drafts: {}, papers: [] };
}
const save = (state) => localStorage.setItem(KEY, JSON.stringify(state));

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const MEDICINE = { name: 'Paracetamol', strength: '500 mg', dose: '1 tablet', frequency: 'three', food: 'after', days: 5, note: '' };
/** Made-up records of the people who are in a bed when the demo starts, by patient id. */
const EXAMPLES = {
  'demo-in-bed-0': (from) => ({
    age_years: 34, sex: 'female', diagnosis: 'Viral fever',
    forms: [{ day: from, age_years: 34, duration_days: 3, main_concern: 'high fever and feeling weak' }],
    notes: ['Drip given for one day. Drinking well since the evening.', 'No fever since the morning. Eating and walking.'],
    tests: [
      { names: ['CBC'], day: from, state: 'read', flagged: ['Platelets: 140 (Low)'] },
      { names: ['Typhoid test'], day: addDays(from, 1), state: 'unread', flagged: [] },
    ],
    medicines: [{ ...MEDICINE, from_day: addDays(from, 1), number: 'RX-EXAMPLE1' }],
  }),
  'demo-in-bed-5': (from) => ({
    age_years: 58, sex: 'male', diagnosis: 'Hernia, operated',
    notes: ['Hernia operation done. No problems during it.', 'The wound is clean and dry. Walking with help.'],
    medicines: [{ ...MEDICINE, name: 'Ibuprofen', strength: '400 mg', frequency: 'twice', from_day: addDays(from, 1), number: 'RX-EXAMPLE2' }],
  }),
};

/** The newest stay of each patient whose consent is active, here or gone for up to 30 days. */
function stays(isShown) {
  const here = demoBeds.stays();
  const gone = load().left.filter(
    (row) => !here.some((h) => h.patient_id === row.patient_id) && Date.parse(row.left_at) > Date.now() - AFTER_DAYS * DAY_MS,
  );
  const newest = gone.filter((row) => !gone.some((r) => r.patient_id === row.patient_id && r.left_at > row.left_at));
  return [...here, ...newest].filter((row) => isShown(row.patient_id));
}

const signedOf = (id) => load().papers.find((page) => page.admission_id === id && !page.cancelled);

const listView = (row) => ({
  admission_id: row.admission_id,
  patient: row.patient,
  doctor: row.doctor,
  mine: row.doctor === ME,
  bed: row.bed,
  ward: wardOf(row.bed).name,
  admitted_day: dayOf(row.admitted_at),
  left_day: row.left_at ? dayOf(row.left_at) : null,
  signed: Boolean(signedOf(row.admission_id)),
});

function testState(order) {
  if (order.status === 'ordered') return 'open';
  if (order.status === 'result_in') return 'unread';
  return order.status !== 'complete' && order.results.at(-1)?.status === 'needs_clarification' ? 'question' : 'read';
}

/** What this browser knows about the demo patient, or about a patient whom reception added. */
function ownRecord(row) {
  const deskId = row.patient_id === ACCOUNT ? null : row.patient_id;
  const since = addDays(dayOf(row.admitted_at), -BEFORE_DAYS);
  const pages = demoPrescriptions.mine(deskId).filter((page) => !page.cancelled);
  const running = (page, m) => Date.parse(page.signed_at) + m.days * DAY_MS > Date.now();
  const reports = demoStore.listReports();
  const forms = demoStore.allIntakes().filter((i) => (i.desk_id || null) === deskId);
  const profile = deskId ? null : demoProfile.get();
  const newest = [...forms].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
  const { next_visit, follow_up } = factsOf(deskId);
  return {
    intake_id: newest?.id || null,
    age_years: profile?.age_years ?? newest?.age_years ?? null,
    sex: profile?.sex || pages[0]?.patient.sex || '',
    name: pages[0]?.patient.name,
    allergies: profile?.allergies || pages[0]?.allergies || '',
    own_medicines: listed(profile?.medicines || ''),
    diagnosis: pages.find((page) => page.diagnosis && page.signed_day >= since)?.diagnosis || '',
    forms: forms
      .filter((i) => dayOf(i.submitted_at) >= since)
      .map((i) => ({ day: dayOf(i.submitted_at), age_years: i.age_years, duration_days: i.duration_days, main_concern: i.main_concern })),
    tests: demoTests
      .mine(reports, deskId)
      .filter((o) => o.status !== 'cancelled' && o.ordered_day >= since)
      .map((o) => ({
        names: o.tests.map((t) => t.name),
        day: o.ordered_day,
        state: testState(o),
        flagged: reports.filter((r) => r.order_id === o.id).flatMap((r) => r.summary.flagged_values || []),
      })),
    medicines: pages.flatMap((page) =>
      page.medicines.filter((m) => running(page, m)).map((m) => ({ ...m, from_day: page.signed_day, number: page.number })),
    ),
    next_visit,
    follow_up,
  };
}

function recordOf(row) {
  const from = dayOf(row.admitted_at);
  const example = EXAMPLES[row.patient_id]?.(from);
  const { removed, notes } = load();
  const made = (example?.notes || []).map((text, n) => ({
    id: `${row.admission_id}-note-${n}`, text, day: addDays(from, n + 1), doctor: ME, mine: true,
  }));
  return {
    forms: [], tests: [], medicines: [], own_medicines: [], next_visit: null, follow_up: null,
    age_years: null, sex: '', allergies: '', diagnosis: '', intake_id: null,
    ...(row.patient_id.startsWith('demo-in-bed-') ? example : ownRecord(row)),
    notes: [...made, ...notes.filter((note) => note.admission_id === row.admission_id)].filter((note) => !removed.includes(note.id)),
  };
}

const ended = (text) => `${text.trim()}${/[.!?।]\s*$/.test(text) ? '' : '.'}`;
const sentence = (text) => ended(text.trim().charAt(0).toUpperCase() + text.trim().slice(1));

/** The record in fixed words, a paragraph for each part, as in agents/discharge/facts.py. */
function fixedText(row, record) {
  const start = [
    `The patient came to the hospital on ${longDay(dayOf(row.admitted_at))} (${wardOf(row.bed).name}).`,
    ...record.forms.map((f) => {
      const days = `${f.duration_days} ${f.duration_days === 1 ? 'day' : 'days'}`;
      const lasted = f.main_concern.toLowerCase().includes(days) ? '' : ` This was going on for ${days}.`;
      return `On the health form of ${longDay(f.day)} the patient, ${f.age_years} years old, wrote: "${ended(f.main_concern)}"${lasted}`;
    }),
    ...(record.diagnosis ? [sentence(`The doctor's diagnosis was: ${record.diagnosis}`)] : []),
  ];
  const noteDays = [...new Set(record.notes.map((note) => note.day))].map((day) => [
    `The doctor wrote on ${longDay(day)}:`,
    ...record.notes.filter((note) => note.day === day).map((note) => sentence(note.text)),
  ]);
  const tests = record.tests.filter((test) => test.state === 'read').flatMap((test) => {
    const names = test.names.join(', ');
    return [
      `A test was ordered on ${longDay(test.day)} (${names}), and a doctor has read the result.`,
      ...(test.flagged.length ? [`Marked in the report of ${names}:`, ...test.flagged.map(sentence)] : []),
    ];
  });
  return [start, ...noteDays, tests].filter((part) => part.length).map((part) => part.join(' ')).join('\n');
}

function toCheck(record) {
  const names = (state) => record.tests.filter((t) => t.state === state).map((t) => t.names.join(', ')).join('; ');
  return [
    names('unread') && `Nobody has read this result yet: ${names('unread')}.`,
    names('question') && `A doctor asked the patient about this result, and there is no newer one: ${names('question')}.`,
    names('open') && `There is no result yet: ${names('open')}.`,
    !record.notes.length && 'There is no note about this stay. Write what was done, so that the papers can say it.',
    !record.medicines.length && 'No signed prescription is still running, so the papers list no medicine to take at home.',
    record.own_medicines.length &&
      `The patient also takes their own medicines: ${record.own_medicines.join(', ')}. Say in the advice if they should go on.`,
    !record.next_visit && !record.follow_up &&
      'No next visit is planned. Write "Come back after" on a prescription, or ask reception to book one.',
  ].filter(Boolean);
}

function paperView(page) {
  const stopped = [...demoPrescriptions.mine()].filter((p) => p.cancelled).map((p) => p.number);
  const gone = load().left.find((row) => row.admission_id === page.admission_id);
  return {
    ...page,
    home_day: gone ? dayOf(gone.left_at) : page.signed_day,
    medicines: page.medicines.map((m) => ({ ...m, stopped: stopped.includes(m.number) })),
  };
}

function find(id, isShown) {
  const row = stays(isShown).find((r) => r.admission_id === id);
  if (!row) throw fail(404, 'Not found.');
  return row;
}

function pageOf(row) {
  const record = recordOf(row);
  const draft = load().drafts[row.admission_id];
  return {
    ...listView(row),
    version: 'demo',
    record,
    to_check: toCheck(record),
    no_ai: 'demo',
    draft: draft ? { ...draft, outdated: draft.text !== fixedText(row, record) } : null,
    prefilled: {
      patient_name: record.name || row.patient,
      age_years: record.age_years,
      sex: record.sex,
      allergies: record.allergies,
      diagnosis: record.diagnosis,
      advice: '',
    },
    has_details: Boolean(demoPrescriptions.details()),
    intake_id: record.intake_id,
    papers: load().papers.filter((page) => page.admission_id === row.admission_id).map(paperView),
  };
}

export const demoStays = {
  list(isShown) {
    return stays(isShown)
      .map(listView)
      .sort((a, b) => Boolean(a.left_day) - Boolean(b.left_day) || b.mine - a.mine || a.admitted_day.localeCompare(b.admitted_day));
  },

  open: (id, isShown) => pageOf(find(id, isShown)),
  isSigned: (id) => Boolean(signedOf(id)),

  /** Reception said that the patient has left. row comes from demoBeds. */
  left(row) {
    const state = load();
    state.left.push({ ...row, left_at: new Date().toISOString() });
    save(state);
  },

  withoutPapers: (isShown) => stays(isShown).map(listView).filter((row) => row.left_day && !row.signed),

  addNote(id, noteId, text, isShown) {
    const row = find(id, isShown);
    const state = load();
    if (!state.notes.some((note) => note.id === noteId)) {
      state.notes.push({
        id: noteId, admission_id: id, text, day: todayText(), mine: true,
        doctor: demoPrescriptions.details()?.full_name || ME,
      });
      save(state);
    }
    return pageOf(row);
  },

  removeNote(id, noteId, isShown) {
    const row = find(id, isShown);
    const state = load();
    state.removed.push(noteId);
    save(state);
    return pageOf(row);
  },

  draft(id, isShown) {
    const row = find(id, isShown);
    const state = load();
    state.drafts[id] = {
      id: Date.now(), text: fixedText(row, recordOf(row)), without_ai: 'demo', own_words: 0, facts: 0, model_id: null,
      written_at: new Date().toISOString(),
    };
    save(state);
    return pageOf(row);
  },

  sign(id, data, isShown) {
    const row = find(id, isShown);
    const state = load();
    if (state.papers.some((page) => page.id === data.paper_id)) return pageOf(row);
    if (signedOf(id)) throw fail(409, 'This stay already has signed papers. Cancel them first.');
    const doctor = demoPrescriptions.details();
    if (!doctor) throw fail(409, 'Please save your registration number and signature first.');
    const record = recordOf(row);
    if (data.no_allergies && record.allergies) {
      throw fail(409, `You ticked no known allergies, but the patient's record says "${record.allergies}". Please write it on the papers.`);
    }
    const now = new Date();
    state.papers.unshift({
      id: data.paper_id,
      number: `DP-${Array.from({ length: 8 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')}`,
      admission_id: id,
      patient_id: row.patient_id,
      signed_day: dayOf(now),
      signed_time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      cancelled: false,
      cancel_reason: null,
      doctor,
      patient: { name: data.patient_name.trim(), age_years: data.age_years, sex: data.sex },
      allergies: data.allergies.trim(),
      admitted_day: dayOf(row.admitted_at),
      wards: [wardOf(row.bed).name],
      diagnosis: data.diagnosis.trim(),
      course: data.course.trim(),
      condition: data.condition.trim(),
      tests: record.tests.map((test) => ({ ...test, flagged: test.state === 'read' ? test.flagged : [] })),
      medicines: record.medicines,
      advice: data.advice.trim(),
      next_visit: record.next_visit,
      follow_up: record.follow_up,
    });
    save(state);
    return pageOf(row);
  },

  cancel(id, paperId, reason, isShown) {
    const row = find(id, isShown);
    const state = load();
    const page = state.papers.find((p) => p.id === paperId && p.admission_id === id);
    if (!page) throw fail(404, 'Not found.');
    if (!page.cancelled) Object.assign(page, { cancelled: true, cancel_reason: reason });
    save(state);
    return pageOf(row);
  },

  /** The papers of the person behind the Demo patient button. */
  mine: () => load().papers.filter((page) => page.patient_id === ACCOUNT).map(paperView),
};
