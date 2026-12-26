import React from 'react';
import { MapPin } from 'lucide-react';
import { dayLabel } from '../lib/appointments.js';
import { SEX } from '../lib/prescription.js';
import { rupees, totalPrice } from '../lib/tests.js';

const LONG_DAY = { weekday: 'long', day: 'numeric', month: 'long' };

/** One test order, as the patient sees it and as it is printed for the lab. */
export function TestOrderSheet({ order }) {
  const { doctor, patient, lab, tests } = order;
  const total = totalPrice(tests);
  const map = lab && `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lab.name}, ${lab.address}`)}`;
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-elevated text-ink print:overflow-visible print:rounded-none print:border-0">
      {order.status === 'cancelled' && (
        <p className="border-b border-danger-line bg-danger-soft px-6 py-3 text-[14px] font-semibold text-danger print:px-0">
          CANCELLED. You do not need these tests. Reason: {order.cancel_reason}
        </p>
      )}
      <header className="flex flex-wrap justify-between gap-x-8 gap-y-2 border-b border-line px-6 py-5 text-[13px] print:px-0">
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
          <h3 className="text-[12px] font-medium text-ink-muted">Where to go</h3>
          <p className="mt-0.5 text-[16px] font-semibold">{lab ? lab.name : 'Any lab you like'}</p>
          {lab ? (
            <div className="text-[13.5px]">
              <p>{lab.address}</p>
              {lab.hours && <p>Open: {lab.hours}</p>}
              {lab.phone && <p>Phone: {lab.phone}</p>}
              <a
                href={map}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 font-medium underline print:hidden"
              >
                <MapPin className="h-3.5 w-3.5" />
                Open in Google Maps
              </a>
              <p className="mt-1.5 text-[12.5px] text-ink-secondary">
                You can also use another lab. Show them this page.
              </p>
            </div>
          ) : (
            <p className="text-[13.5px]">Show them this page.</p>
          )}
        </div>
        <div>
          <h3 className="text-[12px] font-medium text-ink-muted">When</h3>
          <p className="mt-0.5 text-[16px] font-semibold">By {dayLabel(order.due_day, LONG_DAY)}</p>
          {order.late && <p className="text-[13.5px] font-medium text-warn">This day has passed.</p>}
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
                  <span className="font-medium">Before the test:</span> {test.prep}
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
          <span className="text-ink-secondary">Total. The lab may have changed its prices.</span>
          <strong className="font-semibold tabular-nums">{rupees(total)}</strong>
        </p>
      )}
      {order.note && (
        <p className="whitespace-pre-wrap break-words border-t border-line px-6 py-4 text-[14px] print:px-0">
          {order.note}
        </p>
      )}

      <footer className="flex flex-wrap items-end justify-between gap-4 border-t border-line px-6 py-4 print:break-inside-avoid print:px-0">
        <p className="max-w-[380px] text-[12px] font-medium text-ink-secondary">
          TEST VERSION WITH MADE-UP DATA. Do not take this to a real lab. If you feel worse, do not
          wait for a test: call 112 or see a doctor.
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
