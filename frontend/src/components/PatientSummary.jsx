import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { htmlLang, howToTakeLines, listDay, say, urgentText } from '../lib/patientText.js';
import { howToTake, lastVisitText, nextSteps } from '../lib/summaryText.js';

const REFRESH_MS = 30000; // the doctor may sign, order or cancel while this page is open
const TONE = { danger: 'font-medium text-danger', warn: 'font-medium text-warn' };

function Part({ title, children }) {
  return (
    <div className="border-t border-line px-6 py-4">
      <h3 className="text-[12.5px] font-semibold text-ink-muted">{title}</h3>
      <div className="mt-2 text-[14px] leading-relaxed text-ink">{children}</div>
    </div>
  );
}

/** The patient's newest facts in plain words. onOpen(tab) opens the page behind a line. */
export function PatientSummary({ onOpen, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const [summary, setSummary] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setSummary(await api.mySummary());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const steps = summary ? nextSteps(summary, lang) : [];
  const visit = summary && lastVisitText(summary, lang);
  const empty = summary && !steps.length && !visit && !summary.medicines.length && !summary.clinic_note;
  return (
    <>
      <section lang={htmlLang(lang)} className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{t('summary_title')}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            {t('summary_note')}
          </p>
        </div>
        {summary?.urgent_message && (
          <p role="alert" className="flex items-start gap-3 border-t border-danger-line bg-danger-soft px-6 py-4 text-[14px] font-medium text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {urgentText(lang, summary.urgent_message)}
              <span lang="en" className={lang === 'en' ? '' : 'mt-1.5 block font-normal'}>{summary.urgent_message}</span>
            </span>
          </p>
        )}
        {failed && (
          <p role="alert" className="border-t border-line px-6 py-3 text-[13px] font-medium text-danger">
            {t(summary ? 'summary_stale' : 'summary_failed')}
          </p>
        )}
        {!summary && !failed && (
          <p className="border-t border-line px-6 py-4 text-[13px] text-ink-secondary">{t('loading')}</p>
        )}
        {empty && !summary.urgent_message && (
          <p className="border-t border-line px-6 py-4 text-[13.5px] text-ink-secondary">
            {t('summary_empty')}
          </p>
        )}
        {steps.length > 0 && (
          <Part title={t('next')}>
            <ul className="flex flex-col gap-1.5">
              {steps.map((step, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => onOpen(step.tab)}
                    className={`group flex w-full cursor-pointer items-start justify-between gap-3 text-left hover:underline ${TONE[step.tone] || ''}`}
                  >
                    <span className="min-w-0 break-words">{step.text}</span>
                    <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </Part>
        )}
        {summary?.medicines.length > 0 && (
          <Part title={t('medicines_now')}>
            <ul className="flex flex-col gap-2">
              {summary.medicines.map((m, index) => (
                <li key={index} className="break-words">
                  <span className="font-medium">
                    {m.name} {m.strength}
                  </span>
                  {(lang === 'en' ? [howToTake(m)] : howToTakeLines(lang, m, m.from_day)).map((line) => (
                    <span key={line} className="block text-[13px] text-ink-secondary">{line}</span>
                  ))}
                </li>
              ))}
            </ul>
          </Part>
        )}
        {visit && (
          <Part title={t('last_visit_title')}>
            <p className="break-words">{visit}</p>
          </Part>
        )}
        {summary?.clinic_note && (
          <Part title={t('from_clinic', { day: listDay(lang, summary.clinic_note.day) })}>
            {lang !== 'en' && <p className="text-[12.5px] text-ink-muted">{t('own_words')}</p>}
            <p className="whitespace-pre-wrap break-words">{summary.clinic_note.text}</p>
          </Part>
        )}
      </section>
      {summary?.approved && (
        <section lang={htmlLang(lang)} className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <div className="px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{t('approved_title')}</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              {t('approved_note', { doctor: summary.approved.doctor, day: listDay(lang, summary.approved.day) })}
            </p>
            {lang !== 'en' && <p className="mt-0.5 text-[12.5px] text-ink-muted">{t('approved_language')}</p>}
            {/* Not marked with a language: the doctor may have written it in any of them. */}
            <p lang="" className="mt-3 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-ink">
              {summary.approved.text}
            </p>
          </div>
        </section>
      )}
    </>
  );
}
