import React from 'react';
import { Languages } from 'lucide-react';
import { READING_LANGUAGES, htmlLang } from '../lib/patientText.js';

/** The language of the patient's medicines, tests and reminders, or of a page to print. */
export function LanguagePicker({ lang, onPick, label = 'Read your medicines, tests and reminders in' }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-secondary print:hidden">
      <span className="inline-flex items-center gap-1.5">
        <Languages className="h-4 w-4" />
        {label}
      </span>
      <div role="group" aria-label="Language" className="flex gap-1.5">
        {READING_LANGUAGES.map(({ code, label: name }) => (
          <button
            key={code}
            type="button"
            lang={htmlLang(code)}
            aria-pressed={code === lang}
            onClick={() => onPick(code)}
            className={`h-8 cursor-pointer rounded-full border px-3.5 font-medium transition ${
              code === lang
                ? 'border-ink bg-active text-ink'
                : 'border-line bg-elevated text-ink-secondary hover:border-line-strong hover:text-ink'
            }`}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** For the doctor: what this patient will not see translated. */
export function PatientReads({ language, children }) {
  if (!['Hindi', 'Hinglish'].includes(language)) return null;
  return (
    <p className="rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] text-ink">
      This patient reads MediFlow in <strong className="font-semibold">{language}</strong>. {children}
    </p>
  );
}
