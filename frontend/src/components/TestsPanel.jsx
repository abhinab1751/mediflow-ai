import React, { useCallback, useEffect, useState } from 'react';
import { FlaskConical, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel } from '../lib/appointments.js';
import { isOpen, isToDo, orderBadge, testNames } from '../lib/tests.js';
import { dueSoon } from '../lib/reminders.js';
import { LabForm } from './LabForm.jsx';
import { OrderPage } from './OrderPage.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover';
const HEADING = 'text-[15px] font-semibold tracking-[-0.02em] text-ink';

// Results to read first, then late patients, then the rest by day.
const rank = (order) => (order.status === 'result_in' ? 0 : order.late ? 1 : isOpen(order) ? 2 : 3);

function OrderRows({ rows, onOpen }) {
  return rows.map((row) => {
    const { label, className } = orderBadge(row, true);
    return (
      <button
        key={row.id}
        type="button"
        onClick={() => onOpen(row.id)}
        className="flex w-full cursor-pointer flex-wrap items-start gap-x-5 gap-y-1.5 border-b border-line px-6 py-4 text-left text-[13.5px] transition last:border-b-0 hover:bg-hover"
      >
        <span className="min-w-0 flex-1 break-words font-medium text-ink">
          {row.username} · {testNames(row)}
          <span className="block text-[12.5px] font-normal text-ink-secondary">
            Ordered {dayLabel(row.ordered_day)} · by {dayLabel(row.due_day)} ·{' '}
            {row.lab ? row.lab.name : 'any lab'}
            {isToDo(row) && row.desk_phone && ` · No account, call ${row.desk_phone}`}
            {isToDo(row) && row.reminder && ` · Reminded ${dayLabel(row.reminded_day)}`}
            {isToDo(row) && row.remind_day && ` · Patient asked for a reminder on ${dayLabel(row.remind_day)}`}
          </span>
        </span>
        <span className={className}>{label}</span>
      </button>
    );
  });
}

function Labs() {
  const [labs, setLabs] = useState(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(null); // a lab, or 'new'

  const load = useCallback(async () => {
    try {
      setLabs(await api.listLabs());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (editing) {
    return (
      <LabForm
        lab={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          load();
        }}
      />
    );
  }
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
        <div>
          <h2 className={HEADING}>Labs</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            The clinic&apos;s own list. Every doctor here uses it and can change it.
          </p>
        </div>
        <RollButton type="button" className={BUTTON} onClick={() => setEditing('new')}>
          <Plus className="h-3.5 w-3.5" />
          Add a lab
        </RollButton>
      </div>
      {labs?.length ? (
        labs.map((lab) => (
          <div key={lab.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-6 py-4 last:border-b-0">
            <div className="min-w-0 flex-1 break-words text-[13.5px]">
              <p className="font-medium text-ink">
                {lab.name}
                {!lab.active && <span className="text-warn"> · Not used now</span>}
              </p>
              <p className="text-[12.5px] text-ink-secondary">
                {lab.address} · {lab.tests.length} {lab.tests.length === 1 ? 'test' : 'tests'}
              </p>
            </div>
            <RollButton type="button" className={BUTTON} aria-label={`Change ${lab.name}`} onClick={() => setEditing(lab)}>
              Change
            </RollButton>
          </div>
        ))
      ) : (
        <p className="px-6 py-6 text-[13px] text-ink-secondary">
          {labs ? 'No labs yet. Add the first one, so patients know where to go.' : failed ? 'The labs could not be loaded.' : 'Loading…'}
        </p>
      )}
    </section>
  );
}

/** The doctor's open test orders, and the clinic's labs. */
export function TestsPanel({ orders, onReload, onOpenReport }) {
  const [openId, setOpenId] = useState(null);
  const { rows, failed } = orders;
  const open = rows?.find((r) => r.id === openId);
  const warning = failed && (
    <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
      {rows ? 'Could not refresh. This list may be out of date.' : 'Test orders could not be loaded.'}
    </p>
  );
  if (open) {
    return (
      <>
        {warning}
        <OrderPage order={open} mine onClose={() => setOpenId(null)} onChanged={onReload} onOpenReport={onOpenReport} />
      </>
    );
  }
  const sorted = [...(rows || [])].sort(
    (a, b) => rank(a) - rank(b) || a.due_day.localeCompare(b.due_day),
  );
  const closed = sorted.filter((r) => !isOpen(r)).sort((a, b) => b.ordered_day.localeCompare(a.ordered_day));
  const waiting = sorted.filter(isOpen);
  const toRemind = dueSoon(rows).filter((r) => !r.reminder && !r.desk_phone).length;
  return (
    <>
      {warning}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className={HEADING}>Your open test orders</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            To order tests, open a patient&apos;s brief and press Call in, then Order tests.
          </p>
          {toRemind > 0 && (
            <p className="mt-1.5 text-[12.5px] font-medium text-warn">
              {toRemind} {toRemind === 1 ? 'order is' : 'orders are'} due by tomorrow or late, with no
              reminder yet. Open one to send a reminder.
            </p>
          )}
        </div>
        {waiting.length ? (
          <OrderRows rows={waiting} onOpen={setOpenId} />
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <FlaskConical className="h-5 w-5 text-ink-muted" />
            <p className="text-[13px] text-ink-secondary">
              {rows ? 'No open orders.' : failed ? 'Not available.' : 'Loading…'}
            </p>
          </div>
        )}
      </section>
      {closed.length > 0 && (
        <details className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <summary className="cursor-pointer px-6 py-4 text-[13.5px] font-medium text-ink">
            Complete or cancelled ({closed.length})
          </summary>
          <div className="border-t border-line">
            <OrderRows rows={closed} onOpen={setOpenId} />
          </div>
        </details>
      )}
      <Labs />
    </>
  );
}
