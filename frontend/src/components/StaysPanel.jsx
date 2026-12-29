import React from 'react';
import { stayDays } from '../lib/stays.js';
import { EmptyState } from './EmptyState.jsx';

const PILL = 'whitespace-nowrap rounded-full border px-3 py-0.5 text-[13px] font-semibold';

function Papers({ row }) {
  if (row.signed) return <span className={`${PILL} border-success-line bg-success-soft text-success`}>Papers signed</span>;
  if (row.left_day) return <span className={`${PILL} border-warn-line bg-warn-soft text-warn`}>Went home without papers</span>;
  return <span className={`${PILL} border-line bg-subtle text-ink-secondary`}>No papers yet</span>;
}

/** Everyone in a hospital bed, and who went home in the last 30 days. Every doctor sees them all. */
export function StaysPanel({ stays, onOpen }) {
  const { rows, failed } = stays;
  if (!rows) return <EmptyState card loaded={false} failed={failed} failedText="The patients could not be loaded." />;
  const groups = [
    ['In the hospital now', rows.filter((row) => !row.left_day)],
    ['Went home in the last 30 days', rows.filter((row) => row.left_day)],
  ].filter(([, found]) => found.length);
  return (
    <>
      {failed && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}
      <p className="max-w-[720px] text-[15px] leading-relaxed text-ink-secondary">
        Open a patient to write notes about the stay and to prepare the discharge papers. Reception gives
        the beds, and sees only if the papers are signed.
      </p>
      {!groups.length && (
        <EmptyState card icon="bed" title="Nobody is in a bed" text="When reception gives a patient a bed, the patient shows up here." />
      )}
      {groups.map(([title, found]) => (
        <section key={title} className="overflow-hidden rounded-3xl border border-line bg-elevated">
          <h2 className="border-b border-line px-5 py-4 text-[17px] font-semibold tracking-[-0.015em] text-ink md:px-6">{title}</h2>
          {found.map((row) => (
            <button
              key={row.admission_id}
              type="button"
              onClick={() => onOpen(row.admission_id)}
              className="flex w-full cursor-pointer flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-5 py-4 text-left transition last:border-b-0 hover:bg-hover md:px-6"
            >
              <span className="w-11 shrink-0 text-[17px] font-semibold tabular-nums text-ink">{row.bed}</span>
              <span className="min-w-[180px] flex-1 break-words">
                <span className="block text-[16px] font-semibold text-ink">{row.patient}</span>
                <span className="text-[14.5px] text-ink-secondary">
                  {row.ward} · {stayDays(row)} · {row.mine ? 'your patient' : row.doctor}
                </span>
              </span>
              <Papers row={row} />
            </button>
          ))}
        </section>
      ))}
    </>
  );
}
