import { dayLabel } from './appointments.js';
import { isToDo, testNames } from './tests.js';

const LONG_DAY = { weekday: 'long', day: 'numeric', month: 'long' };
const MAX = 400;

const daysText = (days) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`);

/** The orders whose day is tomorrow, today or already past. */
export const dueSoon = (orders) => (orders || []).filter((o) => isToDo(o) && o.days_left <= 1);

/** What the patient reads by itself, from the facts of the order only. */
export function dueText(order) {
  const where = order.lab ? ` at ${order.lab.name}` : '';
  if (order.late) return `${testNames(order)}${where}: the day to do this was ${dayLabel(order.due_day, LONG_DAY)}.`;
  return `${testNames(order)}${where}: please do this ${order.days_left === 1 ? 'by tomorrow' : 'today'}.`;
}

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
