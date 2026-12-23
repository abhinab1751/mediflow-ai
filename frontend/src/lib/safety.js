export const RULES_VERSION = '0.1-unreviewed';

export const WARNING_SIGNS = [
  { value: 'chest_pain', label: 'Chest pain or pressure' },
  { value: 'breathing_difficulty', label: 'Difficulty breathing' },
  { value: 'stroke_signs', label: 'Stroke signs (face droop, slurred speech)' },
  { value: 'heavy_bleeding', label: 'Heavy bleeding' },
  { value: 'unconsciousness', label: 'Passed out or unconscious' },
  { value: 'self_harm_thoughts', label: 'Self-harm thoughts' },
];

export const WARNING_LABEL = Object.fromEntries(WARNING_SIGNS.map((s) => [s.value, s.label]));

const PHRASES = {
  chest_pain: ['chest pain', 'chest pressure', 'chest tightness'],
  breathing_difficulty: ["can't breathe", 'cannot breathe', 'difficulty breathing', 'shortness of breath'],
  stroke_signs: ['face drooping', 'slurred speech', 'sudden weakness'],
  heavy_bleeding: ['heavy bleeding', "bleeding won't stop"],
  unconsciousness: ['unconscious', 'passed out', 'fainted'],
  self_harm_thoughts: ['suicide', 'suicidal', 'kill myself', 'end my life', 'self harm', 'self-harm'],
};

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
    .replace(/\s+/g, ' ');
  const flags = new Set(intake.warning_signs || []);
  for (const [sign, words] of Object.entries(PHRASES)) {
    if (words.some((w) => text.includes(w))) flags.add(sign);
  }
  const sorted = [...flags].sort();
  return {
    escalate: sorted.length > 0,
    flags: sorted,
    message: sorted.length > 0 ? EMERGENCY_MESSAGE : NO_FLAG_MESSAGE,
    rules_version: RULES_VERSION,
  };
}
