// The reception page in demo mode. The people are made up and kept in this browser. It follows the
// same rules as backend/app/services/reception_service.py.
import { demoAppointments } from './demoAppointments.js';
import { demoProfile } from './demoProfile.js';

const KEY = 'mediflow_demo_desk_patients_v1';
const ACCOUNT = 'demo-account'; // the person behind the Demo patient button
const FIRST = [
  { id: 'desk-1', name: 'Demo Meera Pal', phone: '90000 00001' },
  { id: 'desk-2', name: 'Demo Arjun Das', phone: '90000 00002' },
];

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || FIRST;
  } catch {
    return FIRST;
  }
}
const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));
const digits = (text) => text.replace(/\D/g, '').slice(-10);

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function account() {
  const profile = demoProfile.get();
  return { id: ACCOUNT, name: profile?.full_name || 'patient_demo', phone: profile?.phone || '' };
}

function view(person, intakes) {
  const has_account = person.id === ACCOUNT;
  const rows = has_account
    ? demoAppointments.mine(intakes)
    : demoAppointments.ofDeskPatient(person.id, intakes);
  return { ...person, has_account, coming_up: rows.filter((row) => row.can_cancel) };
}

export const demoReception = {
  deskIds: () => load().map((person) => person.id),

  /** False when this patient has withdrawn consent. */
  isShown: (id, consent) => (id === ACCOUNT ? consent : !load().find((p) => p.id === id)?.withdrawn),

  /** Late tests and follow-ups with the name and phone of the demo patient, or of a patient without an account. */
  withNames(tests) {
    const people = load();
    return tests.map(({ desk_id, ...row }) => {
      const { name, phone } = people.find((p) => p.id === desk_id) || account();
      return { ...row, patient: name, phone, patient_id: desk_id || ACCOUNT };
    });
  },

  find(text, consent, intakes) {
    const words = text.trim().toLowerCase();
    const byName = /[^\d ()+-]/.test(words);
    if (byName && words.length < 2) throw fail(422, 'Type at least 2 letters of the name.');
    if (!byName && digits(words).length < 4) {
      throw fail(422, 'Type at least 4 digits of the phone number.');
    }
    return [...load().filter((p) => !p.withdrawn), ...(consent ? [account()] : [])]
      .filter((p) =>
        byName ? p.name.toLowerCase().includes(words) : digits(p.phone).includes(digits(words)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 10)
      .map(({ id, name, phone }) => view({ id, name, phone }, intakes));
  },

  add({ full_name, phone }) {
    if (!/^\+?[0-9][0-9 ()-]*$/.test(phone) || digits(phone).length < 8) {
      throw fail(422, 'This is not a complete phone number.');
    }
    const rows = load();
    let person = rows.find(
      (p) => p.name.toLowerCase() === full_name.toLowerCase() && digits(p.phone) === digits(phone),
    );
    if (!person) {
      person = { id: crypto.randomUUID(), name: full_name, phone };
      rows.push(person);
    } else if (person.withdrawn) {
      person.withdrawn = false;
      demoAppointments.showDeskPatient(person.id);
    }
    save(rows);
    return view({ id: person.id, name: person.name, phone: person.phone }, []);
  },

  withdraw(id) {
    const rows = load();
    rows.find((p) => p.id === id).withdrawn = true;
    save(rows);
    return demoAppointments.hideDeskPatient(id);
  },

  day: (day, consent, intakes) =>
    demoAppointments.clinicDay(day, consent, account().phone, intakes),

  book({ patient_id, via, ...booking }, consent, intakes) {
    if (patient_id === ACCOUNT) {
      return demoAppointments.book(booking, account().name, consent, intakes, { id: null, via });
    }
    const { id, name, phone } = load().find((p) => p.id === patient_id);
    return demoAppointments.book(booking, name, true, intakes, { id, via, phone });
  },
};
