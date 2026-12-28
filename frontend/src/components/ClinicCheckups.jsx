import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { checkupBadge, moneyText, whenText } from '../lib/checkups.js';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000;
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

/** The clinic's check-ups, for the page and for the number in the menu. */
export function useClinicCheckups() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      setRows(await api.clinicCheckups());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { rows, failed, reload, booked: (rows || []).filter((r) => r.status === 'booked').length };
}

function Row({ row, busy, onMark }) {
  const [reason, setReason] = useState(null); // null: not cancelling
  const badge = checkupBadge(row.status);
  const open = row.status === 'booked' || row.status === 'past';
  const canMark = row.today || row.status === 'past';
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{row.patient || 'Details hidden'}</span>
          <span className={badge.className}>{badge.label}</span>
        </div>
        <p className="mt-0.5 text-[13px] text-ink-secondary">
          {whenText(row)} · {row.package.name} · {moneyText(row)}
        </p>
        {row.payment === 'refund_due' && (
          <p className="mt-1 text-[12.5px] text-ink-secondary">
            MediFlow tries the refund again when the patient opens their check-ups.
          </p>
        )}
        {!row.patient && (
          <p className="mt-1 text-[12.5px] text-ink-secondary">This patient has withdrawn consent.</p>
        )}
        {open && row.has_xray && (
          <p className="mt-1.5 text-[12.5px] font-medium text-warn">
            Has an X-ray. The patient said they are not pregnant. Ask again on the day.
          </p>
        )}
      </div>
      {open && reason === null && (
        <div className="flex flex-wrap gap-2">
          {canMark && (
            <>
              <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'no_show')}>
                Did not come
              </RollButton>
              <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'done')}>
                Done
              </RollButton>
            </>
          )}
          {row.status === 'booked' && (
            <RollButton type="button" className={BUTTON} onClick={() => setReason('')}>
              Cancel
            </RollButton>
          )}
        </div>
      )}
      {['done', 'no_show'].includes(row.status) && (
        <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'booked')}>
          Undo
        </RollButton>
      )}
      {open && reason !== null && (
        <div className="flex w-full flex-wrap items-center gap-2">
          <input
            aria-label="Reason for the patient (optional)"
            autoFocus
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for the patient (optional), e.g. the lab is closed on this day"
            className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink outline-none placeholder:text-ink-muted focus:border-ink"
          />
          <RollButton type="button" className={BUTTON} onClick={() => setReason(null)}>
            Keep it
          </RollButton>
          <RollButton
            type="button"
            className={`${BUTTON} text-danger`}
            disabled={busy}
            onClick={() => onMark(row, 'cancel', reason.trim())}
          >
            {row.payment === 'paid' ? 'Yes, cancel and refund' : 'Yes, cancel'}
          </RollButton>
        </div>
      )}
    </article>
  );
}

export function ClinicCheckups({ checkups }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const { rows, failed, reload } = checkups;

  const mark = async (row, step, reason) => {
    setBusy(true);
    try {
      await api.markCheckup(row.id, step, reason);
    } catch (err) {
      showToast(err.message || 'Could not update this.', 'danger');
    }
    await reload();
    setBusy(false);
  };

  const list = rows || [];
  const groups = [
    ['Today', list.filter((r) => r.today && r.status !== 'cancelled')],
    ['Coming up', list.filter((r) => r.status === 'booked' && !r.today)],
    ['Last 7 days and cancelled', list.filter((r) => r.status === 'cancelled' || (!r.today && r.status !== 'booked')).reverse()],
  ];
  return (
    <>
      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          {rows ? 'Could not refresh. This list may be out of date.' : 'Check-ups could not be loaded.'}
        </p>
      )}
      {!list.length && (
        <EmptyState
          card
          loaded={Boolean(rows)}
          failed={failed}
          icon="cardiology"
          title="No check-ups booked"
          text="Patients book them on the website, and you see them here."
        />
      )}
      {groups.filter(([, group]) => group.length).map(([title, group]) => (
        <section key={title} className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
            {title} ({group.length})
          </h2>
          {group.map((row) => (
            <Row key={`${row.id}-${row.status}`} row={row} busy={busy} onMark={mark} />
          ))}
        </section>
      ))}
    </>
  );
}
