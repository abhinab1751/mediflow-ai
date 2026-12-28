// The admin page in demo mode. Invited doctors are made up and kept in this browser.
import { demoAppointments } from './demoAppointments.js';

const KEY = 'mediflow_demo_invited_v1';

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}
const save = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));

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
};
