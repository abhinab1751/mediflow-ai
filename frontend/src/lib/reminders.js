import { dayLabel } from './appointments.js';
import { dayText, knownPhrase, say, typedText } from './patientText.js';
import { isToDo, testNames } from './tests.js';

const LONG_DAY = { weekday: 'long', day: 'numeric', month: 'long' };
const MAX = 400;

const daysText = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

/** The orders whose day is tomorrow, today or already past. */
export const dueSoon = (orders) => (orders || []).filter((o) => isToDo(o) && o.days_left <= 1);

/** What the patient reads by itself, from the facts of the order only. */
export function dueText(order, lang = 'en') {
  const key = order.late ? 'due_late' : { 0: 'due_today', 1: 'due_tomorrow' }[order.days_left];
  return say(lang, key || 'test_to_do', {
    tests: testNames(order),
    where: order.lab ? say(lang, 'at_lab', { lab: order.lab.name }) : '',
    day: dayText(lang, order.due_day),
  });
}

/** The preparation in the patient's language. A doctor's own reminder may have changed it, so
    then only a translation of what that reminder still says is added. */
export const patientPrepLines = (order, lang) =>
  order.tests
    .filter((t) => t.prep)
    .filter((t) => !order.reminder || (order.reminder.includes(t.prep) && knownPhrase(lang, 'prep', t.prep)))
    .map((t) => say(lang, 'before_named', { test: t.name, prep: typedText(lang, 'prep', t.prep) }));

export const prepLines = (order) =>
  order.tests.filter((t) => t.prep).map((t) => `Before ${t.name}: ${t.prep}`);

/** A first version of the doctor's reminder. No AI: every word comes from the order. */
export function reminderDraft(order) {
  const when = order.late
    ? `were due on ${dayLabel(order.due_day, LONG_DAY)}, and we have not received a result yet`
    : `are due ${daysText(order.days_left)}, on ${dayLabel(order.due_day, LONG_DAY)}`;
  const one = order.tests.length === 1;
  const text = [
    `Your ${one ? 'test' : 'tests'} (${testNames(order)}) ${one ? when.replace(/^were/, 'was').replace(/^are/, 'is') : when}.`,
    order.lab ? `Where to go: ${order.lab.name}.` : '',
    ...prepLines(order).map((line) => (/[.!?]$/.test(line) ? line : `${line}.`)),
    'If you have already done it, please send the result here.',
  ];
  return text.filter(Boolean).join(' ').slice(0, MAX);
}

export const MAX_REMINDER = MAX;
