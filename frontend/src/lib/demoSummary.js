// The summary of demo mode, from the made-up records in this browser. It follows the same rules
// as backend/app/services/record_service.py.
import { demoAppointments } from './demoAppointments.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoStore } from './demoStore.js';
import { demoTests } from './demoTests.js';
import { urgentMessage } from './safety.js';

const DAY_MS = 86400000;
const RECENT_DAYS = 30;
const pick = (row, keys) => Object.fromEntries(keys.map((key) => [key, row[key]]));
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function lastVisit(intakes, appointments, openForm) {
  const doctor = demoPrescriptions.details()?.full_name || 'Dr Demo Sen';
  const seen = intakes
    .filter((i) => ['with_doctor', 'done'].includes(i.visit?.status))
    .filter((i) => !openForm || (i.id !== openForm.id && i.submitted_at <= openForm.submitted_at))
    .map((i) => ({ at: i.submitted_at, doctor, reason: i.main_concern }));
  const done = appointments
    .filter((a) => a.status === 'done')
    .map((a) => ({ at: a.starts_at, doctor: a.doctor, reason: a.reason }));
  return [...seen, ...done].sort((a, b) => b.at.localeCompare(a.at))[0] || null;
}

function facts(openForm) {
  const deskId = openForm?.desk_id || null;
  const intakes = demoStore.allIntakes().filter((i) => i.desk_id === deskId);
  const appointments = deskId
    ? demoAppointments.ofDeskPatient(deskId, intakes)
    : demoAppointments.mine(intakes);
  const pages = demoPrescriptions.mine(deskId);
  const next = appointments.find(
    (a) => ['requested', 'booked', 'form_sent'].includes(a.status) && a.day >= dayOf(Date.now()),
  );
  const last = lastVisit(intakes, appointments, openForm);
  const note = intakes
    .map((i) => i.clinician_note)
    .filter(Boolean)
    .sort((a, b) => b.written_at.localeCompare(a.written_at))[0];
  const current = (page) =>
    page.medicines.filter((m) => Date.parse(page.signed_at) + m.days * DAY_MS > Date.now());
  const valid = pages.filter((p) => !p.cancelled);
  const back = valid[0];
  const askedBack =
    !next &&
    back?.follow_up_days &&
    !(last && last.at > back.signed_at) &&
    Date.parse(back.signed_at) + (back.follow_up_days + RECENT_DAYS) * DAY_MS >= Date.now();
  return {
    next_visit: next ? pick(next, ['doctor', 'speciality', 'day', 'time', 'status']) : null,
    last_visit: last && { day: dayOf(last.at), doctor: last.doctor, reason: last.reason },
    clinic_note: note ? { text: note.text, day: dayOf(note.written_at) } : null,
    medicines: valid.flatMap((page) =>
      current(page).map((m) => ({
        ...pick(m, ['name', 'strength', 'dose', 'frequency', 'food', 'days', 'note']),
        from_day: page.signed_day,
        doctor: page.doctor.full_name,
      })),
    ),
    cancelled_prescriptions: pages
      .filter((p) => p.cancelled && current(p).length)
      .map((p) => ({ number: p.number, day: p.signed_day, reason: p.cancel_reason })),
    follow_up: askedBack
      ? { days: back.follow_up_days, from_day: back.signed_day, doctor: back.doctor.full_name }
      : null,
  };
}

const testOf = (order) => ({
  order_id: order.id,
  names: order.tests.map((t) => t.name),
  ...pick(order, ['status', 'late', 'due_day', 'ordered_day']),
  question: order.results.at(-1)?.status === 'needs_clarification',
  lab: order.lab?.name || null,
  doctor: order.doctor.full_name,
});

/** The visits and medicines of the demo patient, or of a patient whom reception added. */
export const factsOf = (deskId) => facts({ desk_id: deskId, id: null, submitted_at: '9999' });

/** What the patient sees on their home page. */
export function demoSummary() {
  const urgent = demoStore
    .listIntakes()
    .filter(
      (i) =>
        i.escalated &&
        Date.now() - Date.parse(i.submitted_at) <= DAY_MS &&
        (i.visit?.status ?? 'waiting') === 'waiting' &&
        !i.visit?.arrived,
    )
    .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0];
  return {
    ...facts(null),
    urgent_message: urgent ? urgentMessage(demoStore.getIntake(urgent.id).flags) : null,
    tests: demoTests
      .mine(demoStore.listReports())
      .filter((o) => !['complete', 'cancelled'].includes(o.status))
      .map(testOf),
  };
}

/** What the doctor sees on the brief of one patient. */
export function demoRecord(intakeId) {
  const reports = demoStore.listReports();
  const intake = demoStore.getIntake(intakeId);
  const deskId = intake.desk_id || null;
  const diagnosed = demoPrescriptions.mine(deskId).find((p) => p.diagnosis && !p.cancelled);
  const since = dayOf(Date.now() - RECENT_DAYS * DAY_MS);
  const values = (order) =>
    reports
      .filter((r) => order.results.some((result) => result.report_id === r.report_id))
      .flatMap((r) => r.summary.flagged_values);
  return {
    ...facts(intake),
    diagnosis: diagnosed ? { text: diagnosed.diagnosis, day: diagnosed.signed_day } : null,
    tests: demoTests
      .mine(reports, deskId)
      .filter((o) => o.status !== 'cancelled' && (o.status !== 'complete' || o.ordered_day >= since))
      .map((o) => ({ ...testOf(o), flagged_values: values(o) })),
  };
}
