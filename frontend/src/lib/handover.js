import { PREGNANCY_LABEL, WARNING_LABEL } from './safety.js';

// Demo mode only. The live note is built by agents/care_coordination/handover.py.
export function buildNote(intake, facts) {
  const status = intake.pregnancy_status || null;
  const ticked = intake.warning_signs || [];
  return {
    signs: intake.flags.map((sign) => ({
      sign,
      found_by: ticked.includes(sign) ? 'patient' : 'rules',
    })),
    patient_words: intake.main_concern,
    age_years: intake.age_years,
    duration_days: intake.duration_days,
    pregnancy_status: status,
    weeks_pregnant: facts.weeks_pregnant ?? null,
    days_since_birth: facts.days_since_birth ?? null,
    started: facts.started || null,
    unknown: [
      ...(status ? [] : ['Whether the patient is pregnant or gave birth recently']),
      ...(status === 'pregnant' && facts.weeks_pregnant == null ? ['Weeks pregnant'] : []),
      ...(status === 'after_birth' && facts.days_since_birth == null
        ? ['Days since the birth']
        : []),
      ...(facts.started ? [] : ['Exact time it started']),
      'Blood pressure',
      'Blood group',
      'Allergies and medicines',
    ],
  };
}

export const FOUND_BY = {
  patient: 'ticked by the patient',
  rules: 'found by the fixed rules',
  ai: 'found by the AI check',
};

export function pregnancyLine(note) {
  if (note.pregnancy_status === 'pregnant') {
    return note.weeks_pregnant == null ? 'Pregnant' : `Pregnant, ${note.weeks_pregnant} weeks`;
  }
  if (note.pregnancy_status === 'after_birth') {
    return note.days_since_birth == null
      ? PREGNANCY_LABEL.after_birth
      : `Gave birth ${note.days_since_birth} day(s) ago`;
  }
  return note.pregnancy_status === 'no' ? 'No' : 'Not known';
}

// Plain text, so it can be read out on a phone call.
export function noteAsText(note) {
  return [
    'URGENT HANDOVER (demo, made-up data)',
    `Danger signs: ${note.signs.map((s) => WARNING_LABEL[s.sign] || s.sign).join(', ')}`,
    `Patient's words: "${note.patient_words}"`,
    `Age: ${note.age_years}`,
    `Pregnancy: ${pregnancyLine(note)}`,
    `Started: ${note.started || 'Not known'} (${note.duration_days} day(s) on the form)`,
    `Not known: ${note.unknown.join(', ')}`,
    'Not checked by a clinician.',
  ].join('\n');
}
