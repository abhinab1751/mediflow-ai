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

// Rows without a desk_id belong to the demo patient, the others to a patient whom reception added.
const rowsOf = (deskId) => load().rows.filter((r) => (r.desk_id || null) === deskId);

export const demoPrescriptions = {
  mine: (deskId = null) => rowsOf(deskId),

  start(brief) {
    const { prescriber } = load();
    const rows = rowsOf(brief.desk_id);
    const last = rows[0];
    return {
      patient: brief.patient,
      age_years: brief.note.age_years,
      pregnancy_status: brief.note.pregnancy_status,
      main_concern: brief.note.patient_words,
      not_seen: brief.status === 'waiting' ? NOT_SEEN : null,
      prescriber,
      profile: brief.desk ? null : demoProfile.get(),
      desk: brief.desk,
      desk_id: brief.desk_id,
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
    const profile = brief.desk || demoProfile.get();
    const source = brief.desk ? 'the form of this visit' : "the patient's profile";
    const saved = profile?.allergies || '';
    const typed = data.allergies;
    const result = checkMedicines(data.medicines, {
      allergies: typed.toLowerCase().includes(saved.toLowerCase())
        ? typed
        : [typed, saved].filter(Boolean).join(', '),
      age_years: brief.note.age_years,
      pregnancy_status: brief.note.pregnancy_status,
      current: [
        ...stillTaking(rowsOf(brief.desk_id)),
        ...listed(profile?.medicines || '').map((name) => ({
          name,
          where: ` (from ${source})`,
        })),
      ],
    });
    if (saved && data.no_allergies) {
      result.warnings.unshift({
        id: `profile:${saved.toLowerCase()}`,
        kind: 'allergy',
        message: `You ticked no known allergies, but ${source} says "${saved}".`,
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
      desk_id: brief.desk_id,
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
