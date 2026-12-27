// The fixed sentences of both summaries. Every fact comes from the record, and no AI is used.
// The patient's sentences are together in PATIENT_TEXT, so other languages can be added there.
import { dayLabel, timeLabel } from './appointments.js';
import { FOOD, FREQUENCY, howLong } from './prescription.js';

const DAY = { weekday: 'long', day: 'numeric', month: 'long' };
const longDay = (day) => dayLabel(day, DAY);
const names = (test) => test.names.join(', ');

const PATIENT_TEXT = {
  en: {
    visit: (v) => `Your appointment with ${v.doctor} is on ${longDay(v.day)} at ${timeLabel(v.time)}.`,
    visitRequested: (v) =>
      `You asked for an appointment with ${v.doctor} on ${longDay(v.day)} at ${timeLabel(v.time)}. The doctor has not accepted it yet.`,
    followUp: (f) =>
      `${f.doctor} asked you to come back ${f.days} ${f.days === 1 ? 'day' : 'days'} after ${longDay(f.from_day)}. You have no appointment yet.`,
    testLate: (t) =>
      `Your test (${names(t)}) was due on ${longDay(t.due_day)}. Please do it now, or send the result if you have it.`,
    testToDo: (t) =>
      `Do your test (${names(t)})${t.lab ? ` at ${t.lab}` : ''} by ${longDay(t.due_day)}. Then send the result here.`,
    resultWaiting: (t) => `You sent the result of ${names(t)}. Your doctor has not read it yet.`,
    resultRead: (t) => `Your doctor has read the result of ${names(t)}.`,
    resultQuestion: (t) => `Your doctor has a question about the result of ${names(t)}. Open Reports to read it.`,
    cancelled: (p) => `Prescription ${p.number} from ${longDay(p.day)} was cancelled. Do not use it.`,
    lastVisit: (v) => `You saw ${v.doctor} on ${longDay(v.day)} for: ${v.reason}`,
  },
};

/** What the patient should do or know next. The most important lines come first. */
export function nextSteps(summary, language = 'en') {
  const text = PATIENT_TEXT[language];
  const testLine = (t) => {
    if (t.question) return { text: text.resultQuestion(t), tone: 'warn', tab: 'reports' };
    if (t.status === 'result_in') return { text: text.resultWaiting(t), tab: 'tests' };
    if (t.status === 'result_seen') return { text: text.resultRead(t), tab: 'tests' };
    return t.late
      ? { text: text.testLate(t), tone: 'warn', tab: 'tests' }
      : { text: text.testToDo(t), tab: 'tests' };
  };
  const visit = summary.next_visit;
  const lines = [
    ...summary.cancelled_prescriptions.map((p) => ({
      text: text.cancelled(p),
      tone: 'danger',
      tab: 'prescriptions',
    })),
    ...summary.tests.map(testLine),
    ...(visit
      ? [{ text: (visit.status === 'requested' ? text.visitRequested : text.visit)(visit), tab: 'appointments' }]
      : []),
    ...(summary.follow_up ? [{ text: text.followUp(summary.follow_up), tab: 'appointments' }] : []),
  ];
  const order = { danger: 0, warn: 1 };
  return lines.sort((a, b) => (order[a.tone] ?? 2) - (order[b.tone] ?? 2));
}

export const lastVisitText = (summary, language = 'en') =>
  summary.last_visit && PATIENT_TEXT[language].lastVisit(summary.last_visit);

/** How to take one medicine, in the doctor's own amounts. No end date is worked out here. */
export function howToTake(medicine) {
  return [
    medicine.dose,
    FREQUENCY[medicine.frequency].label,
    medicine.food === 'any' ? '' : FOOD[medicine.food],
    [howLong(medicine), `from ${dayLabel(medicine.from_day)}`].filter(Boolean).join(' '),
    medicine.note,
  ].filter(Boolean).join(' · ');
}

const TEST_STATUS = {
  ordered: (t) => `no result yet, due ${dayLabel(t.due_day)}`,
  result_in: () => 'RESULT TO READ',
  result_seen: () => 'result read',
  complete: () => 'complete',
};

function doctorTest(test) {
  const status = test.late ? `LATE, was due ${dayLabel(test.due_day)}` : TEST_STATUS[test.status](test);
  const values = test.flagged_values.length ? `. Marked in the report: ${test.flagged_values.join(' · ')}` : '';
  return `${names(test)}: ${status}${test.question ? ', waiting for the patient to answer a question' : ''}${values}`;
}

/** Short lines for the doctor, also used for "Copy as text". */
export function doctorLines(record) {
  const { next_visit: next, last_visit: last, clinic_note: note, follow_up: back, diagnosis } = record;
  const visit = next && `${dayLabel(next.day)}, ${timeLabel(next.time)}, ${next.doctor}`;
  return [
    {
      label: 'Last visit',
      items: last ? [`${dayLabel(last.day)}, ${last.doctor}: ${last.reason}`] : ['None before this one'],
    },
    { label: 'Diagnosis', items: diagnosis ? [`${diagnosis.text} (${dayLabel(diagnosis.day)})`] : [] },
    {
      label: 'Medicines now',
      items: record.medicines.length
        ? record.medicines.map((m) => `${m.name} ${m.strength}, ${howToTake(m)}`)
        : ['None prescribed in MediFlow'],
    },
    {
      label: 'Cancelled',
      tone: 'danger',
      items: record.cancelled_prescriptions.map((p) => `${p.number} (${dayLabel(p.day)}): ${p.reason}`),
    },
    {
      label: 'Tests',
      tone: record.tests.some((t) => t.late || t.status === 'result_in') ? 'warn' : undefined,
      items: record.tests.length ? record.tests.map(doctorTest) : ['None ordered recently'],
    },
    {
      label: 'Next visit',
      items: [
        visit && (next.status === 'requested' ? `${visit} (not accepted yet)` : visit),
        back && `Asked to come back ${back.days} day(s) after ${dayLabel(back.from_day)}, nothing booked`,
      ].filter(Boolean),
    },
    { label: 'Note to the patient', items: note ? [`${note.text} (${dayLabel(note.day)})`] : [] },
  ].filter((line) => line.items.length);
}
