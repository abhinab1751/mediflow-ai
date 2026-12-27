// The fixed sentences of both summaries. Every fact comes from the record, and no AI is used.
// The patient's sentences are in patientWords.json, in three languages.
import { dayLabel, timeLabel } from './appointments.js';
import { dayText, daysText, say } from './patientText.js';
import { FOOD, FREQUENCY, howLong } from './prescription.js';

const names = (test) => test.names.join(', ');

/** What the patient should do or know next. The most important lines come first. */
export function nextSteps(summary, lang = 'en') {
  const t = (key, values) => say(lang, key, values);
  const day = (value) => dayText(lang, value);
  const testLine = (test) => {
    const tests = names(test);
    if (test.question) return { text: t('result_question', { tests }), tone: 'warn', tab: 'reports' };
    if (test.status === 'result_in') return { text: t('result_waiting', { tests }), tab: 'tests' };
    if (test.status === 'result_seen') return { text: t('result_read', { tests }), tab: 'tests' };
    if (test.late) return { text: t('test_late', { tests, day: day(test.due_day) }), tone: 'warn', tab: 'tests' };
    const where = test.lab ? t('at_lab', { lab: test.lab }) : '';
    return { text: t('test_to_do', { tests, where, day: day(test.due_day) }), tab: 'tests' };
  };
  const { next_visit: visit, follow_up: back } = summary;
  const lines = [
    ...summary.cancelled_prescriptions.map((p) => ({
      text: t('cancelled_prescription', { number: p.number, day: day(p.day) }),
      tone: 'danger',
      tab: 'prescriptions',
    })),
    ...summary.tests.map(testLine),
    ...(visit
      ? [{
          text: t(visit.status === 'requested' ? 'visit_requested' : 'visit', {
            doctor: visit.doctor,
            day: day(visit.day),
            time: timeLabel(visit.time),
          }),
          tab: 'appointments',
        }]
      : []),
    ...(back
      ? [{
          text: t('follow_up', { doctor: back.doctor, days: daysText(lang, back.days), day: day(back.from_day) }),
          tab: 'appointments',
        }]
      : []),
  ];
  const order = { danger: 0, warn: 1 };
  return lines.sort((a, b) => (order[a.tone] ?? 2) - (order[b.tone] ?? 2));
}

export function lastVisitText(summary, lang = 'en') {
  const visit = summary.last_visit;
  return visit && say(lang, 'last_visit', { ...visit, day: dayText(lang, visit.day) });
}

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
