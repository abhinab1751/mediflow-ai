// The home page of a patient: everything to do or know, day by day. No AI is used here, every
// fact comes from the records. The order of a day is in inOrder() below.
import { addDays } from './appointments.js';
import { medicinesToday } from './todayReminders.js';
import { isToDo } from './tests.js';

const notOver = (row) => Date.parse(row.starts_at) > Date.now();

/** Asked for or booked and not over. After the form is sent it stays until the day ends. A video
    visit stays as long as its room is open. */
const visitShown = (row, today) =>
  row.can_join ||
  (row.status === 'form_sent' ? row.day >= today : ['requested', 'booked'].includes(row.status) && notOver(row));

/** A form of today that the doctor has not finished. The clinic gives a token for one day only,
    so a form with a visit is a form of today. */
const formShown = (form) =>
  form.visit
    ? form.visit.status !== 'done'
    : form.workflow_status === 'awaiting_review' &&
      new Date(form.submitted_at).toDateString() === new Date().toDateString();

/** A test stands on its last day. When it is late, or the patient asked for a reminder today,
    it stands under today. */
const testDay = (order, today) => (order.late || order.remind_day === today ? today : order.due_day);

/** What has no time comes first, and what is urgent before that. */
const inOrder = (a, b) =>
  (b.urgent || 0) - (a.urgent || 0) || (a.time || '').localeCompare(b.time || '');

/** [{ day, events }], today first and always there. A list that could not be loaded is null. */
export function patientDays({ notices, followUps, intakes, orders, visits, checkups, prescriptions }, today) {
  const days = new Map([[today, []]]);
  const add = (day, event) => days.set(day, [...(days.get(day) || []), event]);

  (notices || []).forEach((notice, index) =>
    add(today, {
      kind: 'notice',
      key: `notice-${index}`,
      urgent: { danger: 2, warn: 1 }[notice.tone],
      notice,
    }),
  );
  (followUps || []).forEach((offer) => add(today, { kind: 'follow_up', key: offer.id, offer }));
  (intakes || [])
    .filter(formShown)
    .forEach((form) => add(today, { kind: 'form', key: form.id, urgent: form.escalated ? 3 : 0, form }));
  (orders || []).filter(isToDo).forEach((order) =>
    add(testDay(order, today), { kind: 'test', key: order.id, urgent: order.late ? 1 : 0, order }),
  );
  (visits || []).filter((row) => visitShown(row, today)).forEach((visit) =>
    add(visit.day, { kind: 'visit', key: visit.id, time: visit.time, visit }),
  );
  (checkups || []).filter((row) => row.status === 'booked' && notOver(row)).forEach((checkup) =>
    add(checkup.day, { kind: 'checkup', key: checkup.id, time: checkup.time, checkup }),
  );
  medicinesToday(prescriptions || [], today).forEach(({ time, medicines }) =>
    add(today, { kind: 'medicine', key: `medicine-${time}`, time, medicines }),
  );

  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, events]) => ({ day, events: events.sort(inOrder) }));
}

export const isTomorrow = (day, today) => day === addDays(today, 1);

/** Medicines that have no time today: only when needed, once, or on another day of the week. */
export function otherMedicines(medicines, days) {
  const same = (m) => [m.name, m.strength, m.dose, m.frequency].join('|');
  const today = new Set(days.flatMap((d) => d.events).flatMap((e) => e.medicines || []).map(same));
  return medicines.filter((m) => !today.has(same(m)));
}
