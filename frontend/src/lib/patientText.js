// What the patient reads about medicines, tests and reminders, in the language they chose.
// No AI translates here: every sentence is in patientWords.json, in three languages. Text that a
// doctor typed is translated only when all of it is a known phrase. If not, it stays as written.
import WORDS from './patientWords.json';
import { dayLabel } from './appointments.js';

export const READING_LANGUAGES = [
  { code: 'en', name: 'English', label: 'English' },
  { code: 'hi', name: 'Hindi', label: 'हिन्दी' },
  { code: 'hinglish', name: 'Hinglish', label: 'Hinglish' },
];
export const languageName = (code) => READING_LANGUAGES.find((l) => l.code === code).name;
/** Undefined for a language that the website does not have, such as one saved before. */
export const languageCode = (name) =>
  READING_LANGUAGES.find((l) => l.name.toLowerCase() === (name || '').trim().toLowerCase())?.code;

/** For the lang attribute, so that a screen reader and the browser know the language. */
export const htmlLang = (lang) => ({ en: 'en', hi: 'hi', hinglish: 'hi-Latn' })[lang];

const fill = (text, values) =>
  text.replace(/\{(\w+)\}/g, (whole, key) => (values[key] === undefined ? whole : String(values[key])));

export function say(lang, key, values = {}) {
  return fill(WORDS.words[key][lang], values);
}

export const daysText = (lang, n) => say(lang, Number(n) === 1 ? 'day' : 'days', { n });

/** "Monday, 28 December" in the patient's language. English is written as on the other pages. */
export function dayText(lang, day, options = { weekday: 'long', day: 'numeric', month: 'long' }) {
  if (lang === 'en') return dayLabel(day, options);
  const [year, month, date] = day.split('-').map(Number);
  const weekday = (new Date(year, month - 1, date).getDay() + 6) % 7; // Monday is 0
  return `${WORDS.weekdays[lang][weekday]}, ${date} ${WORDS.months[lang][month - 1]}`;
}
/** The short form in English lists, such as "Mon, Dec 28". */
export const listDay = (lang, day) => (lang === 'en' ? dayLabel(day) : dayText(lang, day));

/** The translation of a phrase that a doctor typed, or null when any part of it is not known. */
export function knownPhrase(lang, kind, text) {
  if (lang === 'en') return null;
  // A dose is never split: "1 tablet, 2 tablets" must not look like something known.
  const parts = (kind === 'dose' ? [text.trim()] : text.trim().split(/[.,;]\s+/))
    .map((part) => part.replace(/\.$/, '').trim())
    .filter(Boolean);
  const found = parts.map((part) => {
    for (const phrase of WORDS.phrases[kind]) {
      const match = new RegExp(`^(?:${phrase.pattern})$`, 'i').exec(part);
      if (match) return fill(phrase[lang], match);
    }
    return null;
  });
  if (!found.length || found.includes(null)) return null;
  return found.join(lang === 'hi' ? '। ' : '. ') + (kind === 'dose' ? '' : lang === 'hi' ? '।' : '.');
}

/** The emergency advice, or null when its English text is not one of the known ones. */
export const urgentText = (lang, message) =>
  (lang !== 'en' && WORDS.phrases.urgent.find((u) => u.en === message)?.[lang]) || null;

/** How to take one medicine, line by line. The numbers come from the doctor and never change. */
export function howToTakeLines(lang, medicine, fromDay) {
  const once = medicine.frequency === 'once';
  const lines = [
    [
      knownPhrase(lang, 'dose', medicine.dose) || say(lang, 'dose_as_written', { text: medicine.dose }),
      say(lang, `when_${medicine.frequency}`),
      medicine.food === 'any' ? '' : say(lang, `food_${medicine.food}`),
      once ? '' : say(lang, 'for_days', { days: daysText(lang, medicine.days) }),
      fromDay ? say(lang, 'from_day', { day: dayText(lang, fromDay) }) : '',
    ].filter(Boolean).join(' · '),
  ];
  if (medicine.note) lines.push(typedText(lang, 'note', medicine.note));
  return lines;
}

/** A phrase that a doctor typed: translated if it is known, or else marked as not translated. */
export function typedText(lang, kind, text) {
  return lang === 'en' ? text : knownPhrase(lang, kind, text) || `${say(lang, 'own_words')} ${text}`;
}
