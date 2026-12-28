// The assistant in demo mode. It has no AI: it understands only the fixed words in
// agents/patient_replies/words.json. The rest follows backend/app/services/assistant_service.py.
import { addDays } from './appointments.js';
import { demoAppointments } from './demoAppointments.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoProfile } from './demoProfile.js';
import { demoTests } from './demoTests.js';
import { todayText } from './profile.js';
import { chooseTimes, readWords } from './replyWords.js';
import { checkSafetyLocal } from './safety.js';

const KEY = 'mediflow_demo_concerns_v1';
const REMIND_DAYS = 14;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}
const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const dayOf = (iso) => {
  const at = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
};

function keep(text, safety) {
  save([
    ...load(),
    {
      id: crypto.randomUUID(),
      text,
      urgent: safety.escalate,
      flags: safety.flags,
      sent_at: new Date().toISOString(),
      read_at: null,
      read_by: null,
      answer: null,
    },
  ]);
}

function testOffer(wish, reports) {
  const today = todayText();
  const days = new Set([1, 2, 3].map((n) => addDays(today, n)));
  if (wish.day > today && wish.day <= addDays(today, REMIND_DAYS)) days.add(wish.day);
  return {
    orders: demoTests
      .mine(reports)
      .filter((o) => o.status === 'ordered')
      .sort((a, b) => a.due_day.localeCompare(b.due_day))
      .map((o) => ({
        id: o.id,
        due_day: o.due_day,
        late: o.late,
        remind_day: o.remind_day || null,
        tests: o.tests.map((t) => t.name),
      })),
    days: [...days].sort(),
    emails_on: demoProfile.reminders().tests,
  };
}

function medicinesNow() {
  const today = todayText();
  return demoPrescriptions
    .mine()
    .filter((p) => !p.cancelled)
    .flatMap((p) => p.medicines.filter((m) => addDays(p.signed_day, Number(m.days)) >= today))
    .map((m) => [m.name, m.strength].filter(Boolean).join(' '));
}

export const demoAssistant = {
  answer({ text, about, topic }, consent, intakes, reports) {
    const safety = checkSafetyLocal({ main_concern: text });
    const reply = { urgent: false, message: null, sent: false, ai: 'not_used', visits: null, tests: null };
    if (safety.escalate) {
      if (consent) keep(text, safety);
      return { ...reply, urgent: true, message: safety.message, sent: consent };
    }
    if (!consent) throw fail(403, 'Consent is required. You can give it under Privacy & consent.');
    const words = readWords(text, todayText());
    const { wish } = words;
    const asked = wish.day || wish.after || wish.before || wish.avoid.length;
    const isAbout = (name) =>
      topic ? topic === name : words[name] || (!words.visit && !words.test && !words.health && asked && about === name);
    if (words.health || topic === 'health') {
      keep(text, safety);
      reply.sent = true;
    }
    if (isAbout('visit')) {
      reply.visits = demoAppointments
        .timesToMove(intakes)
        .map(({ days, ...row }) => ({ ...row, ...chooseTimes(days, wish) }));
    }
    if (isAbout('test')) reply.tests = testOffer(wish, reports);
    return reply;
  },

  mine: () =>
    load()
      .map((row) => ({
        id: row.id,
        text: row.text,
        day: dayOf(row.sent_at),
        urgent: row.urgent,
        read_day: row.read_at && dayOf(row.read_at),
        doctor: row.read_by,
        answer: row.answer,
      }))
      .reverse(),

  /** For the doctor. Urgent and unread ones come first. */
  list(consent, intakes, patient) {
    if (!consent) return [];
    const rank = (row) => (row.read_at ? 2 : row.urgent ? 0 : 1);
    const newest = [...intakes].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
    return load()
      .map((row) => ({
        ...row,
        patient: demoProfile.get()?.full_name || patient,
        ai_check: row.urgent ? 'not_needed' : 'demo',
        medicines: medicinesNow(),
        intake_id: newest?.id || null,
      }))
      .sort((a, b) => rank(a) - rank(b) || a.sent_at.localeCompare(b.sent_at));
  },

  read(id, answer, doctor) {
    const rows = load();
    const row = rows.find((r) => r.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (answer && row.answer && row.answer !== answer) throw fail(409, 'This message was already answered.');
    if (!row.read_at || (answer && !row.answer)) {
      Object.assign(row, { read_at: new Date().toISOString(), read_by: doctor });
    }
    row.answer = row.answer || answer || null;
    save(rows);
    return row;
  },
};
