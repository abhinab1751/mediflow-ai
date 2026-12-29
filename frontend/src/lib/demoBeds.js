// Made-up beds for demo mode, kept in this browser. It follows the same rules as
// backend/app/services/bed_service.py.
import { WARDS } from './beds.js';

const KEY = 'mediflow_demo_beds_v1';
const BEDS = WARDS.flatMap((ward) => ward.beds);
const DAY_MS = 86400000;
const NOT_FREE = 'This bed is not free any more. Please choose another one.';

// Who is here when the demo starts: bed, name, doctor, days ago.
const FIRST = [
  ['G1', 'Demo Kavya Nair', 'Dr Demo Sen', 3],
  ['G4', 'Demo Imran Ali', 'Dr Demo Sen', 1],
  ['G6', 'Demo Sunita Rao', 'Dr Demo Sen', 2],
  ['C2', 'Demo Aarav Shah', 'Dr Demo Sen', 1],
  ['C5', 'Demo Zoya Khan', 'Dr Demo Sen', 2],
  ['S1', 'Demo Peter Lobo', 'Dr Demo Sen', 4],
  ['S4', 'Demo Lata Iyer', 'Dr Demo Sen', 1],
  ['M3', 'Demo Pooja Gupta', 'Dr Demo Sen', 2],
  ['P2', 'Demo Vikram Jain', 'Dr Demo Sen', 5],
  ['I1', 'Demo Harish Bose', 'Dr Demo Sen', 2],
  ['I3', 'Demo Rekha Das', 'Dr Demo Sen', 1],
];

function first() {
  const beds = { G7: { cleaning: true }, M6: { cleaning: true } };
  FIRST.forEach(([bed, patient, doctor, days], n) => {
    beds[bed] = {
      admission_id: `demo-stay-${n}`,
      patient_id: `demo-in-bed-${n}`,
      patient,
      phone: `90000 001${String(n).padStart(2, '0')}`,
      doctor,
      admitted_at: new Date(Date.now() - days * DAY_MS).toISOString(),
    };
  });
  return beds;
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) return saved;
  } catch {
    // start again with the first ones
  }
  const beds = first();
  save(beds);
  return beds;
}
function save(beds) {
  try {
    localStorage.setItem(KEY, JSON.stringify(beds));
  } catch {
    // ignore
  }
}

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const statusOf = (row) => (!row ? 'free' : row.cleaning ? 'cleaning' : 'taken');

function find(beds, admissionId) {
  const bed = BEDS.find((key) => beds[key]?.admission_id === admissionId);
  if (!bed) throw fail(404, 'Not found.');
  return bed;
}

export const demoBeds = {
  publicBeds() {
    const beds = load();
    return Object.fromEntries(BEDS.map((bed) => [bed, statusOf(beds[bed])]));
  },

  /** isShown(patientId): false when this patient has withdrawn consent. */
  board(isShown) {
    const beds = load();
    return BEDS.map((bed) => {
      const row = beds[bed];
      const status = statusOf(row);
      if (status !== 'taken') return { bed, status, stay: null };
      const { patient_id: patientId, ...stay } = row;
      const hidden = isShown(patientId) ? {} : { patient: null, phone: null };
      return { bed, status, stay: { ...stay, ...hidden } };
    });
  },

  /** Everyone in a bed, for the doctors. */
  stays() {
    const beds = load();
    return BEDS.filter((bed) => statusOf(beds[bed]) === 'taken').map((bed) => ({ bed, ...beds[bed] }));
  },

  admit(bed, person, doctor) {
    const beds = load();
    const here = BEDS.find((key) => beds[key]?.patient_id === person.id);
    if (here) throw fail(409, `This patient is already in bed ${here}. Move them from there instead.`);
    if (beds[bed]) throw fail(409, NOT_FREE);
    beds[bed] = {
      admission_id: crypto.randomUUID(),
      patient_id: person.id,
      patient: person.name,
      phone: person.phone,
      doctor,
      admitted_at: new Date().toISOString(),
    };
    save(beds);
  },

  move(admissionId, bed) {
    const beds = load();
    const old = find(beds, admissionId);
    if (old === bed) return;
    if (beds[bed]) throw fail(409, NOT_FREE);
    beds[bed] = beds[old];
    beds[old] = { cleaning: true };
    save(beds);
  },

  discharge(admissionId) {
    const beds = load();
    const bed = find(beds, admissionId);
    const stay = { bed, ...beds[bed] };
    beds[bed] = { cleaning: true };
    save(beds);
    return stay;
  },

  ready(bed) {
    const beds = load();
    if (statusOf(beds[bed]) === 'taken') throw fail(409, 'A patient is still in this bed.');
    delete beds[bed];
    save(beds);
  },
};
