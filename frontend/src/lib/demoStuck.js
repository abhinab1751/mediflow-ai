// The page "What's stuck" in demo mode: a few made-up examples, and what really waits in this
// browser. It follows the same order as backend/app/services/stuck_service.py.
import { addDays } from './appointments.js';
import { todayText } from './profile.js';

const KEY = 'mediflow_demo_stuck_done_v1';

function doneIds() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

function examples() {
  const today = todayText();
  const row = (id, kind, owner, patient, since, more) => ({
    id: `example-${id}`,
    example: true,
    kind,
    owner,
    patient,
    since: since === null ? null : addDays(today, since),
    doctor: null,
    day: null,
    time: null,
    urgent: false,
    ...more,
  });
  const sen = { doctor: 'Dr Demo Sen', doctor_id: 'doc-1' };
  return [
    row(1, 'follow_up', 'reception', 'Demo Meera Pal', 2, {
      ...sen, day: addDays(today, 2), phone: '90000 00001', patient_id: 'desk-1',
    }),
    row(2, 'test', 'reception', 'Demo Arjun Das', -3, { ...sen, day: addDays(today, -3), phone: '90000 00002' }),
    row(3, 'result', 'doctor', 'Demo Kavita Roy', -2, sen),
    row(4, 'message', 'doctor', 'Demo Arjun Das', -1),
    row(5, 'request', 'doctor', 'Demo Imran Ali', -2, {
      doctor: 'Dr Demo Rao', doctor_id: 'doc-2', day: addDays(today, 3), time: '11:00',
    }),
    row(6, 'question', 'patient', 'Demo Kavita Roy', -4, sen),
    row(7, 'offered', 'patient', 'Demo Rohan Paul', -1, {
      doctor: 'Dr Demo Mehta', doctor_id: 'doc-3', day: addDays(today, 6), call_day: addDays(today, 3),
    }),
  ];
}

export const demoStuck = {
  /** day: what reception sees. offered: open follow-ups that MediFlow has offered.
      noPapers: who went home without discharge papers. */
  board(role, { missed, to_call }, offered, patient, isBooked, noPapers) {
    const done = doneIds();
    const rows = [
      ...examples().filter((row) => !done.includes(row.id) && !(row.kind === 'follow_up' && isBooked(row.patient_id))),
      ...missed.map((row) => ({ ...row, owner: 'reception', since: row.day, urgent: false })),
      ...to_call.map((row) => ({ ...row, kind: 'cancelled', owner: 'reception', since: null, urgent: false })),
      ...noPapers.map((row) => ({
        id: row.admission_id, kind: 'no_papers', owner: 'doctor', patient: row.patient, doctor: row.doctor,
        doctor_id: row.doctor === 'Dr Demo Sen' ? 'doc-1' : 'other', since: row.left_day,
        day: null, time: null, urgent: false,
      })),
      ...offered.map((row) => ({
        id: row.id, kind: 'offered', owner: 'patient', patient, doctor: row.doctor, since: row.offer_day,
        day: row.due_day, time: null, call_day: row.call_day, urgent: false,
      })),
    ];
    return rows
      .map((row) => ({
        ...row,
        mine:
          role === 'reception'
            ? row.owner === 'reception'
            : row.owner === 'doctor' && [undefined, 'doc-1'].includes(row.doctor_id),
      }))
      .sort((a, b) => (a.since || '').localeCompare(b.since || ''));
  },

  isExample: (id) => id.startsWith('example-'),

  finish(id) {
    localStorage.setItem(KEY, JSON.stringify([...doneIds(), id]));
    return { id };
  },
};
