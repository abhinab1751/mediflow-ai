import RULES from '../../../agents/safety/radiation_rules.json';
import { say } from './patientText.js';

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The same check as agents/safety/radiation.py. The server checks again. */
export function radiationWarnings(names, { age_years, pregnancy_status }) {
  const { patterns, pregnant, not_answered, ask_from_age, ask_to_age } = RULES.radiation;
  let message = null;
  if (pregnancy_status === 'pregnant') message = pregnant;
  else if (!pregnancy_status && age_years >= ask_from_age && age_years <= ask_to_age) {
    message = not_answered;
  }
  if (!message) return [];
  return names
    .filter((name) => patterns.some((p) => new RegExp(p).test(name.toLowerCase())))
    .map((name) => `${name} ${message}`);
}

export const findTest = (lab, name) => lab?.tests.find((t) => same(t.name, name));

/** The chosen tests that this lab does not do. */
export const notDoneBy = (lab, tests) =>
  tests.filter((t) => !findTest(lab, t.name)).map((t) => t.name);

/** Every test name on the clinic's list, once each. */
export function allTestNames(labs) {
  const names = new Map();
  labs.forEach((lab) => lab.tests.forEach((t) => names.set(t.name.toLowerCase(), t.name)));
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

/** How to prepare: what the doctor wrote, or else what the chosen lab says. */
export function prepOf(test, lab, labs) {
  if (test.prep !== null) return test.prep;
  const from = findTest(lab, test.name) || labs.map((l) => findTest(l, test.name)).find((t) => t?.prep);
  return from?.prep || '';
}

export const rupees = (amount) => `₹${amount.toLocaleString('en-IN')}`;

/** The total, or null when the price of any test is not known. */
export function totalPrice(tests) {
  if (!tests.length || tests.some((t) => t?.price === null || t?.price === undefined)) return null;
  return tests.reduce((sum, t) => sum + t.price, 0);
}

export const WHEN = [
  [0, 'Today'],
  [1, 'By tomorrow'],
  [3, 'Within 3 days'],
  [7, 'Within a week'],
  [14, 'Within 2 weeks'],
  [30, 'Within a month'],
];

const TONES = {
  plain: 'border-line-strong bg-active text-ink',
  good: 'border-success-line bg-success-soft text-success',
  warn: 'border-warn-line bg-warn-soft text-warn',
  bad: 'border-danger-line bg-danger-soft text-danger',
  quiet: 'border-line bg-subtle text-ink-secondary',
};

/** The label for a badge. The doctor and the patient read it from their own side. */
export function orderBadge(order, forDoctor, lang = 'en') {
  const status = order.late ? 'late' : order.status;
  const [doctorLabel, tone] = {
    late: ['No result yet, late', 'warn'],
    ordered: ['Waiting for the result', 'plain'],
    result_in: ['Result to read', forDoctor ? 'bad' : 'good'],
    result_seen: ['Result read', 'good'],
    complete: ['Complete', 'quiet'],
    cancelled: ['Cancelled', 'quiet'],
  }[status];
  const label = forDoctor ? doctorLabel : say(lang, `badge_${status}`);
  return { label, className: `shrink-0 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium ${TONES[tone]}` };
}

export const testNames = (order) => order.tests.map((t) => t.name).join(', ');

/** Still needs something from the patient, or still open for the doctor. */
export const isToDo = (order) => order.status === 'ordered';
export const isOpen = (order) => !['complete', 'cancelled'].includes(order.status);

export const EMPTY_LAB = {
  name: '',
  address: '',
  phone: '',
  hours: '',
  active: true,
  tests: [{ name: '', price: null, prep: '' }],
};

// Made up, to try the page quickly.
export const EXAMPLE_LAB = {
  name: 'Demo Hospital Lab',
  address: 'Ground floor, 1 Test Road, Kolkata',
  phone: '',
  hours: 'Monday to Saturday, 7 AM to 6 PM',
  active: true,
  tests: [
    { name: 'CBC', price: 300, prep: '' },
    { name: 'Fasting blood sugar', price: 100, prep: 'Only water for 8 hours.' },
    { name: 'Urine routine', price: 150, prep: '' },
    { name: 'X-ray chest', price: 400, prep: '' },
  ],
};
