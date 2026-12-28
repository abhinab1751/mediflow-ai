// What a patient's message is about, for demo mode, which has no AI. It follows the same rules as
// agents/patient_replies/reading.py and times.py, and reads the same words.
import WORDS from '../../../agents/patient_replies/words.json';
import { addDays } from './appointments.js';

const DAYS_AHEAD = 14;
const MOST_TIMES = 6;
const OTHER_DAYS = 3;
const TIMES_A_DAY = 2;
const compile = (pattern, flags) => new RegExp(pattern.normalize('NFC'), flags);
const ABOUT = Object.fromEntries(
  ['visit', 'test', 'health'].map((name) => [name, WORDS[name].map((p) => compile(p))]),
);
const CLAUSES = compile(WORDS.clauses);
const WHOLE = compile(WORDS.not_free.whole);
const UNTIL = compile(WORDS.not_free.until);
const DAYS = [...WORDS.days].reverse().map(([p, n]) => [compile(p), compile(p, 'g'), n]);
const WEEKDAYS = WORDS.weekdays.map((p) => compile(p));
const BEFORE = WORDS.before.map((p) => compile(p));
const PARTS = WORDS.parts.map(([p, after, before]) => [compile(p), after, before]);

const weekdayOf = (day) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday is 0

function daysIn(text, today) {
  const found = [];
  let rest = text;
  for (const [pattern, every, days] of DAYS) {
    if (pattern.test(rest)) {
      found.push(addDays(today, days));
      rest = rest.replace(every, ' ');
    }
  }
  WEEKDAYS.forEach((pattern, weekday) => {
    if (pattern.test(rest)) {
      found.push(addDays(today, ((weekday - weekdayOf(today) + 13) % 7) + 1));
    }
  });
  for (const match of rest.matchAll(compile(WORDS.date, 'g'))) {
    for (let n = 0; n < DAYS_AHEAD; n += 1) {
      if (Number(addDays(today, n).slice(8)) === Number(match[1])) found.push(addDays(today, n));
    }
  }
  return found;
}

function hoursIn(text) {
  const [, partAfter, partBefore] = PARTS.find(([p]) => p.test(text)) || [null, null, null];
  let after = null;
  let before = null;
  for (const match of text.matchAll(compile(WORDS.clock, 'g'))) {
    let hour = Number(match[1]);
    const sign = (match[3] || '')[0];
    if (sign === 'p' || (sign !== 'a' && (hour < 7 || (hour < 12 && partAfter === '16:00')))) {
      hour = hour < 12 ? hour + 12 : hour;
    } else if (sign === 'a' && hour === 12) hour = 0;
    if (hour > 23) continue;
    const at = `${String(hour).padStart(2, '0')}:${match[2] || '00'}`;
    const end = match.index + match[0].length;
    if (BEFORE[0].test(text.slice(0, match.index)) || BEFORE[1].test(text.slice(end))) before = at;
    else after = at;
  }
  return after || before ? { after, before } : { after: partAfter, before: partBefore };
}

export function readWords(message, today) {
  const text = message
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .normalize('NFC')
    .replace(/[^\S\n]+/g, ' ');
  const wanted = [];
  const avoid = [];
  for (const clause of text.split(CLAUSES)) {
    const until = UNTIL.exec(clause);
    if (WHOLE.test(clause)) avoid.push(...daysIn(clause, today));
    else if (until) {
      const end = until.index + until[0].length;
      avoid.push(...daysIn(clause.slice(0, end), today));
      wanted.push(...daysIn(clause.slice(end), today));
    } else wanted.push(...daysIn(clause, today));
  }
  const about = (name) => ABOUT[name].some((p) => p.test(text));
  return {
    visit: about('visit'),
    test: about('test'),
    health: about('health'),
    wish: {
      day: wanted[0] || null,
      avoid: avoid.filter((day) => !wanted.includes(day)),
      ...hoursIn(text),
    },
  };
}

const spread = (times, count) =>
  times.length <= count
    ? times
    : Array.from({ length: count }, (_, n) => times[Math.floor((n * (times.length - 1)) / (count - 1))]);

/** days: [{ day, times: [{ time }] }]. as_asked says whether these are what the patient wanted. */
export function chooseTimes(all, wish) {
  const days = all.filter((d) => d.times.length && !wish.avoid.includes(d.day));
  const fitting = days
    .map((d) => ({
      ...d,
      times: d.times.filter(
        (t) => (!wish.after || t.time >= wish.after) && (!wish.before || t.time < wish.before),
      ),
    }))
    .filter((d) => d.times.length);
  const first = fitting.find((d) => d.day === wish.day);
  if (first) {
    return { as_asked: true, times: wish.after ? first.times.slice(0, MOST_TIMES) : spread(first.times, MOST_TIMES) };
  }
  const sameDay = days.find((d) => d.day === wish.day);
  if (sameDay) return { as_asked: false, times: spread(sameDay.times, MOST_TIMES) };
  return {
    as_asked: !wish.day && (fitting.length > 0 || !(wish.after || wish.before)),
    times: (fitting.length ? fitting : days)
      .slice(0, OTHER_DAYS)
      .flatMap((d) => (wish.after ? d.times.slice(0, TIMES_A_DAY) : spread(d.times, TIMES_A_DAY))),
  };
}

const HINGLISH =
  /\b(?:hai|hain|hoon|hun|nahi|nahin|kal|aaj|parso|mujhe|mera|meri|mein|kya|karna|raha|rahi|gaya|gayi|baad|pehle|baje|dard|chakkar|paya|sakta|sakti)\b/i;

/** The answer comes in the language of the message, or else in the chosen language. */
export function languageOf(message, lang) {
  if (/[\u0900-\u097f]/.test(message)) return 'hi';
  return HINGLISH.test(message) ? 'hinglish' : lang;
}
