// The same file the server uses, so demo mode and the live API follow identical rules.
import redFlags from '../../../agents/safety/red_flags.json';

export const RULES_VERSION = redFlags.version;

export const WARNING_SIGNS = [
  { value: 'chest_pain', label: 'Chest pain or pressure' },
  { value: 'breathing_difficulty', label: 'Difficulty breathing' },
  { value: 'stroke_signs', label: 'Stroke signs (face droop, slurred speech)' },
  { value: 'heavy_bleeding', label: 'Heavy bleeding' },
  { value: 'unconsciousness', label: 'Passed out or unconscious' },
  { value: 'self_harm_thoughts', label: 'Self-harm thoughts' },
];

// Shown only when the patient is pregnant or gave birth recently.
export const PREGNANCY_SIGNS = [
  { value: 'pregnancy_bleeding', label: 'Bleeding in pregnancy', stages: ['pregnant'] },
  { value: 'after_birth_bleeding', label: 'Heavy bleeding after birth', stages: ['after_birth'] },
  { value: 'severe_headache_or_vision', label: 'Severe headache or blurred vision', stages: ['pregnant', 'after_birth'] },
  { value: 'sudden_swelling', label: 'Sudden swelling of the face or hands', stages: ['pregnant', 'after_birth'] },
  { value: 'fits', label: 'Fits', stages: ['pregnant', 'after_birth'] },
  { value: 'baby_moving_less', label: 'Baby moving less or not at all', stages: ['pregnant'] },
  { value: 'waters_broken', label: 'Waters broken early or without labour pains', stages: ['pregnant'] },
  { value: 'fever', label: 'High fever or bad-smelling discharge', stages: ['pregnant', 'after_birth'] },
  { value: 'severe_weakness', label: 'Extreme weakness or breathlessness', stages: ['pregnant', 'after_birth'] },
  { value: 'long_labour', label: 'Labour longer than 12 hours', stages: ['pregnant'] },
];

export const PREGNANCY_OPTIONS = [
  { value: '', label: 'Prefer not to answer' },
  { value: 'pregnant', label: 'Pregnant' },
  { value: 'after_birth', label: 'Gave birth in the last 6 weeks' },
  { value: 'no', label: 'No' },
];

export const PREGNANCY_LABEL = Object.fromEntries(PREGNANCY_OPTIONS.map((o) => [o.value, o.label]));

export const WARNING_LABEL = Object.fromEntries([...WARNING_SIGNS, ...PREGNANCY_SIGNS].map((s) => [s.value, s.label]));

const PATTERNS = Object.fromEntries(
  Object.entries(redFlags.patterns).map(([sign, patterns]) => [
    sign,
    patterns.map((p) => new RegExp(p.normalize('NFC'))),
  ]),
);

const compile = (patterns) => patterns.map((p) => new RegExp(p.normalize('NFC')));
const PREGNANCY_CONTEXT = Object.entries(redFlags.pregnancy.context).map(([stage, patterns]) => [
  stage,
  compile(patterns),
]);
const PREGNANCY_RULES = Object.entries(redFlags.pregnancy.signs).map(([sign, rule]) => ({
  sign,
  when: rule.when,
  patterns: compile(rule.patterns),
}));

function pregnancyFlags(text, status) {
  // The message counts even when the form says "no": it may be about someone else.
  const stages = new Set(['any', status]);
  for (const [stage, patterns] of PREGNANCY_CONTEXT) {
    if (patterns.some((p) => p.test(text))) stages.add(stage);
  }
  return PREGNANCY_RULES.filter(
    (rule) => rule.when.some((w) => stages.has(w)) && rule.patterns.some((p) => p.test(text)),
  ).map((rule) => rule.sign);
}

export const EMERGENCY_MESSAGE =
  'This may need urgent help. Call 112 now or go to the nearest emergency department. ' +
  'If you are thinking about harming yourself, you can also call Tele-MANAS on 14416. ' +
  'Do not wait for a reply from this app.';

export const NO_FLAG_MESSAGE =
  'No configured warning sign was detected. This does not mean you are safe. ' +
  'If you feel very unwell or are worried, call 112 or see a doctor.';

export function checkSafetyLocal(intake) {
    const text = String(intake.main_concern || '')
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .normalize('NFC')
    .replace(/\s+/g, ' ');
  const flags = new Set(intake.warning_signs || []);
  for (const [sign, patterns] of Object.entries(PATTERNS)) {
    if (patterns.some((p) => p.test(text))) flags.add(sign);
  }
  for (const sign of pregnancyFlags(text, intake.pregnancy_status)) flags.add(sign);
  const sorted = [...flags].sort();
  return {
    escalate: sorted.length > 0,
    flags: sorted,
    message: sorted.length > 0 ? EMERGENCY_MESSAGE : NO_FLAG_MESSAGE,
    rules_version: RULES_VERSION,
  };
}
