import React from 'react';
import { MapPin } from 'lucide-react';
import { dayLabel } from '../lib/appointments.js';
import { dayText, htmlLang, knownPhrase, say } from '../lib/patientText.js';
import { SEX } from '../lib/prescription.js';
import { rupees, totalPrice } from '../lib/tests.js';

/** One test order, as the patient sees it and as it is printed for the lab. The patient's name,
    the tests and what the doctor typed always stay readable for the lab. */
export function TestOrderSheet({ order, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const { doctor, patient, lab, tests } = order;
  const total = totalPrice(tests);
  const map = lab && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lab.name}, ${lab.address}`)}`;
  return (
    <article lang={htmlLang(lang)} className="overflow-hidden rounded-2xl border border-line bg-elevated text-ink print:overflow-visible print:rounded-none print:border-0">
      {order.status === 'cancelled' && (
        <p className="border-b border-danger-line bg-danger-soft px-6 py-3 text-[14px] font-semibold text-danger print:px-0">
          {t('order_cancelled')} {t('reason', { text: order.cancel_reason })}
        </p>
      )}
      <header lang="en" className="flex flex-wrap justify-between gap-x-8 gap-y-2 border-b border-line px-6 py-5 text-[13px] print:px-0">
        <div>
          <h2 className="text-[17px] font-semibold">Tests for {patient.name}</h2>
          <p>
            {patient.age_years} years, {SEX[patient.sex]}
          </p>
        </div>
        <div className="sm:text-right print:text-right">
          <p>Ordered {dayLabel(order.ordered_day, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          <p className="text-ink-secondary">{order.number}</p>
        </div>
      </header>

      <div className="grid gap-5 border-b border-line px-6 py-5 sm:grid-cols-2 print:grid-cols-2 print:px-0">
        <div className="break-words">
          <h3 className="text-[12px] font-medium text-ink-muted">{t('where_to_go')}</h3>
          <p className="mt-0.5 text-[16px] font-semibold">{lab ? lab.name : t('any_lab')}</p>
          {lab ? (
            <div className="text-[13.5px]">
              <p>{lab.address}</p>
              {lab.hours && <p>{t('open_hours', { text: lab.hours })}</p>}
              {lab.phone && <p>{t('phone', { text: lab.phone })}</p>}
              <a
                href={map}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 font-medium underline print:hidden"
              >
                <MapPin className="h-3.5 w-3.5" />
                {t('open_map')}
              </a>
              <p className="mt-1.5 text-[12.5px] text-ink-secondary">
                {t('another_lab')}
              </p>
            </div>
          ) : (
            <p className="text-[13.5px]">{t('show_page')}</p>
          )}
        </div>
        <div>
          <h3 className="text-[12px] font-medium text-ink-muted">{t('when')}</h3>
          <p className="mt-0.5 text-[16px] font-semibold">{t('by_day_title', { day: dayText(lang, order.due_day) })}</p>
          {order.late && <p className="text-[13.5px] font-medium text-warn">{t('day_passed')}</p>}
        </div>
      </div>

      <ol className="flex flex-col px-6 py-2 print:px-0">
        {tests.map((test, index) => (
          <li
            key={test.name}
            className="flex gap-3 border-b border-line-subtle py-3 last:border-b-0 print:break-inside-avoid"
          >
            <span className="w-5 shrink-0 text-[14px] tabular-nums text-ink-muted">{index + 1}.</span>
            <div className="min-w-0 flex-1 break-words">
              <p className="text-[15px] font-semibold">{test.name}</p>
              {test.prep && (
                <p className="mt-0.5 text-[14px]">
                  <span className="font-medium">{t('before_test')}</span>{' '}
                  {knownPhrase(lang, 'prep', test.prep)}
                  {lang !== 'en' && (
                    <span className="block text-[12.5px] text-ink-secondary">
                      {!knownPhrase(lang, 'prep', test.prep) && t('own_words')} {test.prep}
                    </span>
                  )}
                  {lang === 'en' && test.prep}
                </p>
              )}
            </div>
            {test.price !== null && (
              <p className="shrink-0 text-[13.5px] tabular-nums">{rupees(test.price)}</p>
            )}
          </li>
        ))}
      </ol>
      {total !== null && (
        <p className="flex flex-wrap justify-between gap-2 border-t border-line px-6 py-3 text-[13.5px] print:px-0">
          <span className="text-ink-secondary">{t('total')}</span>
          <strong className="font-semibold tabular-nums">{rupees(total)}</strong>
        </p>
      )}
      {order.note && (
        <p className="whitespace-pre-wrap break-words border-t border-line px-6 py-4 text-[14px] print:px-0">
          {lang !== 'en' && <span className="block text-[12.5px] text-ink-secondary">{t('own_words')}</span>}
          {order.note}
        </p>
      )}

      <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-line px-6 py-4 print:break-inside-avoid print:px-0">
        <p className="max-w-[380px] text-[12px] font-medium text-ink-secondary">
          {t('order_footer')}
        </p>
        <div className="text-center">
          <img src={doctor.signature} alt="Doctor's signature" className="h-16 rounded bg-white" />
          <p className="border-t border-line-strong pt-1 text-[12.5px]">
            {doctor.full_name}
            <span className="block text-ink-secondary">Reg. No. {doctor.registration_number}</span>
          </p>
        </div>
      </footer>
    </article>
  );
}
