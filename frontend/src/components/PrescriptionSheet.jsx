import React from 'react';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { daysText, howToTakeLines, htmlLang, say } from '../lib/patientText.js';
import { FOOD, FREQUENCY, SEX, howLong } from '../lib/prescription.js';

const LONG_DAY = { day: 'numeric', month: 'long', year: 'numeric' };

/** The prescription as it is printed. Without a number it is a preview, not yet signed.
    The signed English text is always there; another language only adds lines for the patient. */
export function PrescriptionSheet({ page, lang = 'en' }) {
  const added = (key, values) =>
    lang !== 'en' && (
      <span lang={htmlLang(lang)} className="mt-1 block">
        {say(lang, key, values)}
      </span>
    );
  const { doctor, patient } = page;
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-elevated text-ink print:overflow-visible print:rounded-none print:border-0">
      {page.cancelled && (
        <p className="border-b border-danger-line bg-danger-soft px-6 py-3 text-[14px] font-semibold text-danger print:px-0">
          CANCELLED. Do not use this prescription. Reason: {page.cancel_reason}
          {added('sheet_cancelled')}
        </p>
      )}
      <header className="flex flex-wrap justify-between gap-x-8 gap-y-3 border-b border-line px-6 py-5 print:px-0">
        <div>
          <h2 className="text-[17px] font-semibold">{doctor.full_name}</h2>
          <p className="text-[13px]">{doctor.qualification}</p>
          <p className="text-[13px]">
            Reg. No. {doctor.registration_number}, {doctor.council}
          </p>
        </div>
        <div className="sm:text-right">
          <p className="text-[14px] font-medium">{doctor.clinic_name}</p>
          <p className="max-w-[280px] text-[13px] text-ink-secondary">{doctor.clinic_address}</p>
        </div>
      </header>

      <div className="grid gap-x-8 gap-y-1 border-b border-line px-6 py-4 text-[13px] sm:grid-cols-2 print:grid-cols-2 print:px-0">
        <p>
          <strong className="font-semibold">{patient.name}</strong>, {patient.age_years} years,{' '}
          {SEX[patient.sex]}
        </p>
        <p className="sm:text-right print:text-right">
          {page.number
            ? `${dayLabel(page.signed_day, LONG_DAY)}, ${timeLabel(page.signed_time)}`
            : 'Not signed yet'}
        </p>
        <p className="break-words">{patient.address}</p>
        <p className="sm:text-right print:text-right">{page.number}</p>
        <p className="break-words sm:col-span-2 print:col-span-2">
          Allergies: <strong className="font-semibold">{page.allergies || 'None known'}</strong>
          {page.diagnosis && ` · Diagnosis: ${page.diagnosis}`}
        </p>
      </div>

      <div className="px-6 py-4 print:px-0">
        <div className="text-[20px] font-semibold" aria-label="Medicines">
          ℞
        </div>
        {lang !== 'en' && !page.cancelled && (
          <p className="text-[13px] text-ink-secondary">{added('sheet_intro')}</p>
        )}
        <ol className="mt-1 flex flex-col">
          {page.medicines.map((m, index) => (
            <li
              key={index}
              className="flex gap-3 border-b border-line-subtle py-3 last:border-b-0 print:break-inside-avoid"
            >
              <span className="w-5 shrink-0 text-[14px] tabular-nums text-ink-muted">{index + 1}.</span>
              <div className="min-w-0 flex-1 break-words">
                <p className="text-[15px] font-semibold">
                  {m.name.toUpperCase()} {m.strength}
                  <span className="text-[13px] font-normal text-ink-secondary">
                    {' '}
                    {m.form === 'other' ? '' : m.form}
                    {m.brand && ` (${m.brand})`}
                  </span>
                </p>
                <p className="mt-0.5 text-[14px]">
                  {m.dose} · {FREQUENCY[m.frequency].label} {howLong(m)}
                  {m.food !== 'any' && ` · ${FOOD[m.food]}`}
                </p>
                {m.note && <p className="mt-0.5 text-[13px] text-ink-secondary">{m.note}</p>}
                {lang !== 'en' && !page.cancelled && (
                  <div lang={htmlLang(lang)} className="mt-2 rounded-lg bg-subtle px-3 py-2 text-[14.5px] font-medium leading-relaxed print:border print:border-line">
                    {howToTakeLines(lang, m).map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                )}
              </div>
              <p className="shrink-0 text-right text-[13px]">
                <span className="block text-[11.5px] text-ink-muted">Total</span>
                {m.quantity}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {(page.advice || page.follow_up_days) && (
        <div className="border-t border-line px-6 py-4 text-[13.5px] print:px-0">
          {page.advice && <p className="whitespace-pre-wrap break-words">{page.advice}</p>}
          {page.advice && <p className="text-[12.5px] text-ink-secondary">{added('sheet_advice')}</p>}
          {page.follow_up_days && (
            <p className="mt-1 font-medium">
              Come back after {page.follow_up_days} {page.follow_up_days === 1 ? 'day' : 'days'}.
              {added('come_back', { days: daysText(lang, page.follow_up_days) })}
            </p>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-line px-6 py-4 print:break-inside-avoid print:px-0">
        <p className="max-w-[380px] text-[12px] font-medium text-ink-secondary">
          TEST VERSION WITH MADE-UP DATA. Not valid for buying medicines. If you feel worse, call
          112 or see a doctor.
          {added('sheet_footer')}
          {added('ask_clinic')}
        </p>
        <div className="text-center">
          {page.number ? (
            <img src={doctor.signature} alt="Doctor's signature" className="h-16 rounded bg-white" />
          ) : (
            <div className="flex h-16 items-center text-[13px] text-ink-muted">Signature goes here</div>
          )}
          <p className="border-t border-line-strong pt-1 text-[12.5px]">{doctor.full_name}</p>
        </div>
      </footer>
    </article>
  );
}
