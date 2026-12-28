import { FOUND_BY, pregnancyLine } from './handover.js';
import { allergyText } from './profile.js';
import { WARNING_LABEL } from './safety.js';
import { doctorLines } from './summaryText.js';
import { formatShortDate } from './utils.js';

// Demo mode only. The live list comes from agents/care_coordination/brief.py.
export function questionsToAsk(note, hasMedicines, hasPastVisits, asked = false) {
  const status = note.pregnancy_status;
  const questions = [
    ...(status === 'pregnant' && note.weeks_pregnant == null
      ? ['How many weeks pregnant are you?']
      : []),
    ...(status === 'after_birth' && note.days_since_birth == null
      ? ['How many days ago was the birth?']
      : []),
    ...(status ? [] : ['If it applies: are you pregnant, or did you give birth recently?']),
    ...(note.started ? [] : ['When exactly did it start?']),
    'Is it getting better, worse or staying the same?',
  ];
  if (asked) return questions; // a doctor already asked the rest in the form
  return [
    ...questions,
    hasMedicines
      ? 'Are you still taking the medicines in your reports, and anything else?'
      : 'Which medicines are you taking?',
    'Are you allergic to anything?',
    ...(hasPastVisits ? [] : ['Do you have any long-term illness, or past operations?']),
  ];
}

const AI_CHECK_TEXT = {
  clear: 'None found by the rules or the AI check. This does not rule out an emergency.',
  not_used: 'None found by the fixed rules. No AI check is used for a patient without an account.',
  unavailable: 'None found by the fixed rules. The AI safety check did not run.',
  demo: 'None found by the fixed rules. Demo mode has no AI check.',
};

export function noSignsText(brief) {
  return AI_CHECK_TEXT[brief.ai_check] || AI_CHECK_TEXT.unavailable;
}

export function signText(sign) {
  return `${WARNING_LABEL[sign.sign] || sign.sign} (${FOUND_BY[sign.found_by]})`;
}

export function startedText(note) {
  const days = `${note.duration_days} day(s) on the form`;
  return note.started ? `${note.started} · ${days}` : days;
}

export function reportLine(report) {
  const kind = report.document_type.replaceAll('_', ' ');
  const when = report.report_date || `sent ${formatShortDate(report.sent_at)}`;
  return `${report.title} (${kind}, ${when})`;
}

/** What the doctor asked at the start of the visit of a patient without an account. */
export const deskFacts = (desk) => [
  ['Allergies', desk.allergies || 'None known'],
  ['Medicines now', desk.medicines || 'None written'],
  ['Long-term illnesses', desk.conditions || 'None written'],
  ['Phone', desk.phone],
];

// Plain text, to paste into the clinic's own software.
export function briefAsText(brief) {
  const { note } = brief;
  const list = (items) => items.map((item) => `- ${item}`);
  return [
    `PATIENT NOTES (test version, made-up data)${brief.urgent ? ' - URGENT' : ''}`,
    `Token ${brief.token ?? 'not given'} · ${brief.patient} · ${note.age_years} years`,
    ...doctorLines(brief.record).map((line) => `${line.label}: ${line.items.join('; ')}`),
    `${brief.desk ? 'Main concern' : "Patient's words"}: "${note.patient_words}"`,
    `Started: ${startedText(note)}`,
    `Pregnancy: ${pregnancyLine(note)}`,
    `Warning signs: ${note.signs.length ? note.signs.map(signText).join('; ') : noSignsText(brief)}`,
    ...(brief.profile
      ? [
          `Allergies (from the profile): ${allergyText(brief.profile)}`,
          `Medicines (from the profile): ${brief.profile.medicines.replace(/\s*\n\s*/g, ', ') || 'none written'}`,
          `Long-term illnesses (from the profile): ${brief.profile.conditions.replace(/\s*\n\s*/g, ', ') || 'none written'}`,
        ]
      : []),
    ...(brief.desk
      ? deskFacts(brief.desk).map(([label, value]) => `${label}: ${value.replace(/\s*\n\s*/g, ', ')}`)
      : []),
    '',
    'Worth asking:',
    ...list(brief.questions),
    '',
    `Reports (${brief.reports_total}, read automatically, check the originals):`,
    ...(brief.reports.length
      ? brief.reports.flatMap((r) => [
          `- ${reportLine(r)}`,
          ...r.safety_flags.map((f) => `    Urgent wording: ${WARNING_LABEL[f] || f}`),
          ...r.flagged_values.map((v) => `    Marked value: ${v}`),
          ...(r.flagged_text || []).map((v) => `    The report also says: ${v}`),
          ...r.medications.map((m) => `    Medicine: ${m}`),
          ...(r.patient_note ? [`    Patient's note: ${r.patient_note}`] : []),
        ])
      : ['- None sent']),
    '',
    `Past visits (${brief.past_visits_total}):`,
    ...(brief.past_visits.length
      ? brief.past_visits.flatMap((v) => [
          `- ${formatShortDate(v.submitted_at)}${v.urgent ? ' (urgent)' : ''}: ${v.main_concern}`,
          ...(v.clinician_note ? [`    Clinic's note: ${v.clinician_note}`] : []),
        ])
      : ['- None in MediFlow']),
    '',
    'Not a diagnosis. Not checked by a clinician.',
  ].join('\n');
}
