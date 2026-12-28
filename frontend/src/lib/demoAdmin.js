// The admin page in demo mode. Invited doctors are made up and kept in this browser, and so are
// receptionists.
import { demoAppointments } from './demoAppointments.js';

const KEY = 'mediflow_demo_invited_v1';
const RECEPTION_KEY = 'mediflow_demo_reception_staff_v1';
const FIRST_STAFF = [
  { id: 'desk-staff-1', name: 'Demo Receptionist', email: 'reception@example.test', status: 'active' },
];

function load(key = KEY, first = []) {
  try {
    return JSON.parse(localStorage.getItem(key)) || first;
  } catch {
    return first;
  }
}
const save = (rows, key = KEY) => localStorage.setItem(key, JSON.stringify(rows));

export const demoAdmin = {
  doctors: () =>
    [...demoAppointments.adminList(), ...load()].sort((a, b) => a.name.localeCompare(b.name)),

  add({ email, full_name }) {
    if (this.doctors().some((d) => d.email === email.toLowerCase())) {
      throw new Error('This person is already a doctor.');
    }
    const doctor = {
      id: crypto.randomUUID(),
      name: full_name,
      email: email.toLowerCase(),
      status: 'invited',
      speciality: '',
      department: '',
      coming_up: 0,
    };
    save([...load(), doctor]);
    return { result: 'invited', name: full_name, email: doctor.email, email_sent: true };
  },

  remove(id) {
    const invited = load();
    if (!invited.some((d) => d.id === id)) return demoAppointments.removeDoctor(id);
    save(invited.filter((d) => d.id !== id));
    return { cancelled: 0 };
  },

  reception: () =>
    load(RECEPTION_KEY, FIRST_STAFF).sort((a, b) => a.name.localeCompare(b.name)),

  addReceptionist({ email, full_name }) {
    const staff = this.reception();
    if (staff.some((p) => p.email === email.toLowerCase())) {
      throw new Error('This person is already reception staff.');
    }
    const person = {
      id: crypto.randomUUID(),
      name: full_name,
      email: email.toLowerCase(),
      status: 'invited',
    };
    save([...staff, person], RECEPTION_KEY);
    return { result: 'invited', name: full_name, email: person.email, email_sent: true };
  },

  removeReceptionist(id) {
    save(this.reception().filter((p) => p.id !== id), RECEPTION_KEY);
    return { removed: true };
  },
};
