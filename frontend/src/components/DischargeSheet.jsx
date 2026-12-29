import React from 'react';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { daysText, htmlLang, howToTakeLines, listDay, say } from '../lib/patientText.js';
import { FOOD, FREQUENCY, SEX, howLong } from '../lib/prescription.js';
import { LONG_DAY } from '../lib/stays.js';

function Part({ title, children }) {
  return (
    <section className="border-t border-line px-6 py-4 text-[14px] leading-relaxed print:px-0 print:py-2">
      <h3 className="mb-1 text-[14px] font-semibold text-ink print:break-after-avoid">{title}</h3>
      {children}
    </section>
  );
}

/** The discharge papers as they are printed. The signed English text is always there; another
    language only adds lines for the patient. */
export function DischargeSheet({ page, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const added = (key, values) =>
    lang !== 'en' && (
      <span lang={htmlLang(lang)} className="mt-0.5 block font-normal">
        {t(key, values)}
      </span>
    );
  // Both in English and, when chosen, in the patient's own language.
  const both = (key, values) => (
    <>
      {say('en', key, values)}
      {added(key, values)}
    </>
  );
  const { doctor, patient, next_visit: visit, follow_up: back } = page;
  const stopped = page.medicines.filter((m) => m.stopped);
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-elevated text-ink print:overflow-visible print:rounded-none print:border-0">
      {page.cancelled && (
        <p className="border-b border-danger-line bg-danger-soft px-6 py-3 text-[14px] font-semibold text-danger print:px-0">
          CANCELLED. Do not use these discharge papers. Reason: {page.cancel_reason}
          {added('discharge_cancelled')}
        </p>
      )}
      {!page.cancelled && stopped.length > 0 && (
        <p className="border-b border-danger-line bg-danger-soft px-6 py-3 text-[14px] font-semibold text-danger print:px-0">
          {both('discharge_stopped', { names: stopped.map((m) => m.name).join(', ') })}
        </p>
      )}
      <header className="flex flex-wrap justify-between gap-x-8 gap-y-3 border-b border-line px-6 py-5 print:px-0 print:py-3">
        <div>
          <h2 className="text-[19px] font-semibold">Discharge papers</h2>
          <p className="text-[13px] tabular-nums text-ink-secondary">{page.number}</p>
        </div>
        <div className="sm:text-right">
          <p className="text-[14px] font-medium">{doctor.clinic_name}</p>
          <p className="max-w-[280px] text-[13px] text-ink-secondary">{doctor.clinic_address}</p>
        </div>
      </header>
      <div className="grid gap-x-8 gap-y-1 px-6 py-4 text-[13.5px] sm:grid-cols-2 print:grid-cols-2 print:px-0 print:py-2">
        <p className="break-words">
          <strong className="font-semibold">{patient.name}</strong>, {patient.age_years} years, {SEX[patient.sex]}
        </p>
        <p className="sm:text-right print:text-right">Came: {dayLabel(page.admitted_day, LONG_DAY)}</p>
        <p>{page.wards.join(', then ')}</p>
        <p className="sm:text-right print:text-right">Going home: {dayLabel(page.home_day, LONG_DAY)}</p>
        <p className="break-words sm:col-span-2 print:col-span-2">
          Allergies: <strong className="font-semibold">{page.allergies || 'None known'}</strong>
        </p>
      </div>

      <Part title="Diagnosis"><p className="break-words">{page.diagnosis}</p></Part>
      <Part title="What happened in the hospital"><p className="whitespace-pre-wrap break-words">{page.course}</p></Part>
      <Part title="On going home"><p className="break-words">{page.condition}</p></Part>

      {page.tests.length > 0 && (
        <Part title="Tests">
          <ul className="flex flex-col gap-1.5">
            {page.tests.map((test, index) => (
              <li key={index} className="break-words print:break-inside-avoid">
                <span className="font-medium">{test.names.join(', ')}</span>, ordered {dayLabel(test.day)}:{' '}
                <span className={test.state === 'read' ? '' : 'font-medium text-warn'}>{both(`discharge_test_${test.state}`)}</span>
                {test.flagged.length > 0 && <span className="block">Marked in the report: {test.flagged.join('; ')}</span>}
              </li>
            ))}
          </ul>
        </Part>
      )}

      <Part title="Medicines to take at home">
        {!page.medicines.length && <p>{both('discharge_no_medicines')}</p>}
        <ol className="flex flex-col">
          {page.medicines.map((m, index) => (
            <li key={index} className="flex gap-3 border-b border-line-subtle py-2.5 last:border-b-0 print:break-inside-avoid print:py-1">
              <span className="w-5 shrink-0 tabular-nums text-ink-muted">{index + 1}.</span>
              <div className="min-w-0 flex-1 break-words">
                <p className={`font-semibold ${m.stopped ? 'line-through' : ''}`}>{m.name.toUpperCase()} {m.strength}</p>
                {m.stopped ? (
                  <p className="font-semibold text-danger">{both('cancelled_do_not_use')}</p>
                ) : (
                  <>
                    <p>
                      {m.dose} · {FREQUENCY[m.frequency].label} {howLong(m)}
                      {m.food !== 'any' && ` · ${FOOD[m.food]}`} · from {dayLabel(m.from_day)}
                    </p>
                    {m.note && <p className="text-[13px] text-ink-secondary">{m.note}</p>}
                    {lang !== 'en' && !page.cancelled && (
                      <div lang={htmlLang(lang)} className="mt-1.5 rounded-lg bg-subtle px-3 py-2 font-medium print:border print:border-line">
                        {howToTakeLines(lang, m, m.from_day).map((line) => <p key={line}>{line}</p>)}
                      </div>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ol>
      </Part>

      {page.advice && <Part title="Advice from the doctor"><p className="whitespace-pre-wrap break-words">{page.advice}</p></Part>}
      {(visit || back) && (
        <Part title="Next visit">
          {visit ? (
            <>
              <p>
                {visit.doctor}, {dayLabel(visit.day, LONG_DAY)} at {timeLabel(visit.time)}
                {visit.status === 'requested' && '. The doctor has not accepted this time yet.'}
              </p>
              {lang !== 'en' && (
                <p lang={htmlLang(lang)}>
                  {t(visit.status === 'requested' ? 'discharge_visit_asked' : 'discharge_visit', {
                    day: listDay(lang, visit.day), time: timeLabel(visit.time),
                  })}
                </p>
              )}
            </>
          ) : (
            <p>
              Come back {back.days} {back.days === 1 ? 'day' : 'days'} after {dayLabel(back.from_day, LONG_DAY)}, to {back.doctor}.
              {lang !== 'en' && (
                <span lang={htmlLang(lang)} className="block">
                  {t('discharge_back', { day: listDay(lang, back.from_day), days: daysText(lang, back.days) })}
                </span>
              )}
            </p>
          )}
        </Part>
      )}

      <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-line px-6 py-4 print:break-inside-avoid print:px-0 print:py-2">
        <div className="max-w-[400px] text-[12.5px] font-medium text-ink-secondary">
          <p>TEST VERSION WITH MADE-UP DATA. If you feel worse at home, call 112 or go to the nearest emergency department.</p>
          {added('discharge_footer')}
          {added('discharge_own_words')}
        </div>
        <div className="text-center">
          <img src={doctor.signature} alt="Doctor's signature" className="mx-auto h-16 rounded bg-white" />
          <p className="border-t border-line-strong pt-1 text-[12.5px]">{doctor.full_name}, {doctor.qualification}</p>
          <p className="text-[12px] text-ink-secondary">Reg. No. {doctor.registration_number}, {doctor.council}</p>
          <p className="text-[12px] text-ink-secondary">Signed {dayLabel(page.signed_day, LONG_DAY)}, {timeLabel(page.signed_time)}</p>
        </div>
      </footer>
    </article>
  );
}
