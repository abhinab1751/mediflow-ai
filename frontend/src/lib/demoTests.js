// Made-up labs and test orders for demo mode, kept in this browser. It follows the same rules
// as backend/app/services/lab_service.py.
import { addDays } from './appointments.js';
import { NOT_SEEN } from './demoPrescriptions.js';
import { EXAMPLE_LAB, findTest, notDoneBy, radiationWarnings } from './tests.js';

const KEY = 'mediflow_demo_tests_v1';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LABS = [
  { id: 'lab-demo-1', ...EXAMPLE_LAB },
  {
    id: 'lab-demo-2',
    name: 'Demo City Diagnostics',
    address: '22 Sample Street, Kolkata',
    phone: '',
    hours: 'Every day, 8 AM to 8 PM',
    active: true,
    tests: [
      { name: 'CBC', price: 280, prep: '' },
      { name: 'Thyroid (TSH)', price: 350, prep: '' },
      { name: 'Ultrasound abdomen', price: 1200, prep: 'Ask the lab how to prepare.' },
    ],
  },
];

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
  return { labs: LABS, orders: [] };
}

function save(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

const pad = (n) => String(n).padStart(2, '0');
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function view(order, reports) {
  const results = reports.filter((r) => r.order_id === order.id && r.status !== 'pending_confirmation');
  let status = 'ordered';
  if (order.cancelled) status = 'cancelled';
  else if (order.completed) status = 'complete';
  else if (results.some((r) => r.status === 'submitted_for_review')) status = 'result_in';
  else if (results.length) status = 'result_seen';
  return {
    ...order,
    status,
    days_left: Math.round((Date.parse(order.due_day) - Date.parse(today())) / 86400000),
    late: status === 'ordered' && order.due_day < today(),
    results: results.map((r) => ({
      report_id: r.report_id,
      title: r.title,
      status: r.status,
      urgent: r.safety_escalated,
    })),
  };
}

const byName = (a, b) => a.name.localeCompare(b.name);

export const demoTests = {
  labs: () => load().labs.sort(byName),

  saveLab(id, lab) {
    const state = load();
    const row = { id, ...lab };
    state.labs = [...state.labs.filter((l) => l.id !== id), row];
    save(state);
    return row;
  },

  mine: (reports, deskId = null) =>
    load().orders.filter((o) => (o.desk_id || null) === deskId).map((o) => view(o, reports)),

  doctorOrders: (reports, isShown, username) =>
    load()
      .orders.filter((o) => isShown(o.desk_id))
      .map((o) => ({ ...view(o, reports), username: o.desk_id ? o.username : username })),

  // started: what the prescription page needs, which is the same patient and doctor
  start(started, reports) {
    const { labs, orders: all } = load();
    const orders = all.filter((o) => (o.desk_id || null) === started.desk_id);
    const { prescriptions: _unused, last, ...patient } = started;
    const before = orders[0]?.patient || last;
    return {
      ...patient,
      last: before ? { name: before.name, sex: before.sex } : null,
      labs: labs.filter((l) => l.active).sort(byName),
      orders: orders.map((o) => ({ ...view(o, reports), mine: true })),
    };
  },

  order(started, intakeId, data) {
    const state = load();
    const done = state.orders.find((o) => o.id === data.order_id);
    if (done) return view(done, []);
    if (started.not_seen) throw fail(409, NOT_SEEN);
    const lab = data.lab_id ? state.labs.find((l) => l.id === data.lab_id && l.active) : null;
    if (data.lab_id && !lab) {
      throw fail(409, "This lab is no longer on the clinic's list. Choose another one.");
    }
    const missing = lab ? notDoneBy(lab, data.tests) : [];
    if (missing.length) throw fail(409, `${lab.name} does not do: ${missing.join(', ')}.`);
    const warnings = radiationWarnings(data.tests.map((t) => t.name), started);
    if (warnings.some((w) => !data.accepted.includes(w))) throw fail(409, warnings.join(' '));
    const row = {
      id: data.order_id,
      number: `TO-${Array.from({ length: 8 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')}`,
      intake_id: intakeId,
      desk_id: started.desk_id,
      desk_phone: started.desk?.phone || null,
      username: started.patient,
      ordered_day: today(),
      due_day: addDays(today(), data.within_days),
      cancel_reason: null,
      doctor: started.prescriber,
      patient: { name: data.patient_name, age_years: started.age_years, sex: data.sex },
      tests: data.tests.map((t) => ({ ...t, price: findTest(lab, t.name)?.price ?? null })),
      lab: lab && { name: lab.name, address: lab.address, phone: lab.phone, hours: lab.hours },
      note: data.note.trim(),
    };
    state.orders.unshift(row);
    save(state);
    return view(row, []);
  },

  step(id, name, reason, reports) {
    const state = load();
    const row = state.orders.find((o) => o.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (row.cancelled) {
      if (name === 'cancel') return view(row, reports);
      throw fail(409, 'This order was cancelled.');
    }
    if (name === 'cancel') {
      if (row.completed || view(row, reports).results.length) {
        throw fail(409, "A result has already come in, so this can't be cancelled. Mark it as complete instead.");
      }
      row.cancelled = true;
      row.cancel_reason = reason;
    } else {
      row.completed = name === 'complete';
    }
    save(state);
    return view(row, reports);
  },

  remind(id, text, reports) {
    const state = load();
    const row = state.orders.find((o) => o.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (row.desk_id) {
      throw fail(409, 'This patient has no account and cannot see a reminder. Please call.');
    }
    if (view(row, reports).status !== 'ordered') {
      throw fail(409, 'This order no longer waits for a result, so no reminder is needed.');
    }
    row.reminder = text;
    row.reminded_day = today();
    save(state);
    return view(row, reports);
  },

  remindMe(id, day, reports) {
    const state = load();
    const row = state.orders.find((o) => o.id === id && !o.desk_id);
    if (!row) throw fail(404, 'Not found.');
    if (view(row, reports).status !== 'ordered') {
      throw fail(409, 'This test no longer waits for a result, so no reminder is needed.');
    }
    if (day <= today() || day > addDays(today(), 14)) {
      throw fail(422, 'Please choose a day within the next 14 days.');
    }
    row.remind_day = day;
    save(state);
    return view(row, reports);
  },

  /** For reception: no result came in, and nobody has called yet. It never says which test. */
  late: (reports, isShown) =>
    load()
      .orders.filter((o) => isShown(o.desk_id) && !o.called)
      .map((o) => view(o, o.desk_id ? [] : reports))
      .filter((o) => o.late && o.due_day >= addDays(today(), -14) && !(o.remind_day >= today()))
      .map((o) => ({
        kind: 'test', id: o.id, day: o.due_day, time: null, doctor: o.doctor.full_name, desk_id: o.desk_id,
      })),

  called(id) {
    const state = load();
    const row = state.orders.find((o) => o.id === id);
    if (row) row.called = true;
    save(state);
    return { id };
  },

  checkOpen(id) {
    const row = load().orders.find((o) => o.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (row.cancelled || row.completed) {
      throw fail(409, 'Your doctor has already closed this test order. Send it as a normal report.');
    }
  },
};
