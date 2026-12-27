// Made-up prescriptions for demo mode, kept in this browser. It follows the same rules as
// backend/app/services/prescription_service.py.
import { checkMedicines } from './medicines.js';
import { demoProfile } from './demoProfile.js';
import { listed } from './profile.js';

const KEY = 'mediflow_demo_prescriptions_v1';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return { prescriber: null, rows: [] };
}

function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

const pad = (n) => String(n).padStart(2, '0');

function stillTaking(rows) {
  return rows
    .filter((r) => !r.cancelled)
    .flatMap((r) =>
      r.medicines.filter((m) => Date.parse(r.signed_at) + m.days * 86400000 > Date.now()),
    );
}

export const NOT_SEEN =
  'Press Call in first. You can only do this for a patient you have seen.';

// Demo mode has one patient, so every saved prescription belongs to them.
export const demoPrescriptions = {
  mine: () => load().rows,

  start(brief) {
    const { prescriber, rows } = load();
    const last = rows[0];
    return {
      patient: brief.patient,
      age_years: brief.note.age_years,
      pregnancy_status: brief.note.pregnancy_status,
      main_concern: brief.note.patient_words,
      not_seen: brief.status === 'waiting' ? NOT_SEEN : null,
      prescriber,
      profile: demoProfile.get(),
      last: last ? { ...last.patient, allergies: last.allergies } : null,
      prescriptions: rows.map((r) => ({ ...r, mine: true })),
    };
  },

  details: () => load().prescriber,

  savePrescriber(details) {
    save({ ...load(), prescriber: details });
    return details;
  },

  check(brief, data) {
    const profile = demoProfile.get();
    const saved = profile?.allergies || '';
    const typed = data.allergies;
    const result = checkMedicines(data.medicines, {
      allergies: typed.toLowerCase().includes(saved.toLowerCase())
        ? typed
        : [typed, saved].filter(Boolean).join(', '),
      age_years: brief.note.age_years,
      pregnancy_status: brief.note.pregnancy_status,
      current: [
        ...stillTaking(load().rows),
        ...listed(profile?.medicines || '').map((name) => ({
          name,
          where: " (from the patient's profile)",
        })),
      ],
    });
    if (saved && data.no_allergies) {
      result.warnings.unshift({
        id: `profile:${saved.toLowerCase()}`,
        kind: 'allergy',
        message: `You ticked no known allergies, but the patient's profile says "${saved}".`,
      });
    }
    return result;
  },

  sign(brief, { prescription_id, accepted, ...data }) {
    const state = load();
    const done = state.rows.find((r) => r.id === prescription_id);
    if (done) return done;
    if (brief.status === 'waiting') throw fail(409, NOT_SEEN);
    const checked = this.check(brief, data);
    if (checked.blocked.length) throw fail(409, checked.blocked.join(' '));
    if (checked.warnings.some((w) => !accepted.includes(w.id))) {
      throw fail(409, 'There are new warnings. Please check the prescription again.');
    }
    const now = new Date();
    const row = {
      id: prescription_id,
      number: `RX-${Array.from({ length: 8 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')}`,
      intake_id: brief.intake_id,
      signed_at: now.toISOString(),
      signed_day: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      signed_time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      cancelled: false,
      cancel_reason: null,
      doctor: state.prescriber,
      patient: {
        name: data.patient_name,
        address: data.patient_address,
        age_years: brief.note.age_years,
        sex: data.sex,
      },
      allergies: data.allergies,
      diagnosis: data.diagnosis,
      medicines: data.medicines,
      advice: data.advice.trim(),
      follow_up_days: data.follow_up_days,
    };
    state.rows.unshift(row);
    save(state);
    return row;
  },

  cancel(id, reason) {
    const state = load();
    const row = state.rows.find((r) => r.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (!row.cancelled) {
      row.cancelled = true;
      row.cancel_reason = reason;
      save(state);
    }
    return row;
  },
};
