import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { stuckKind, waitingText } from '../lib/stuck.js';
import { useToast } from '../context/ToastContext.jsx';
import { ClinicIcon } from './ClinicIcon.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-4.5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
const OWNERS = [
  ['reception', 'Reception', 'bell'],
  ['doctor', 'Doctors', 'general'],
  ['patient', 'Patients', 'person'],
];

function Row({ row, busy, isDoctor, onOpen, onBook, onFinish }) {
  const kind = stuckKind(row);
  const waiting = waitingText(row);
  return (
    <article className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4.5 last:border-b-0 md:px-6">
      <span className={`grid h-12 w-12 shrink-0 place-items-center self-start rounded-2xl ${row.urgent ? 'bg-danger-soft' : 'bg-subtle'}`}>
        <ClinicIcon name={row.urgent ? 'alert' : kind.icon} className="icon-small h-6 w-6" />
      </span>
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-[16px] font-semibold text-ink">{row.patient}</h3>
          {row.urgent && (
            <span className="rounded-full border border-danger-line bg-danger-soft px-2.5 py-0.5 text-[13px] font-semibold text-danger">Urgent</span>
          )}
          {waiting && (
            <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[13px] font-medium tabular-nums text-ink-secondary">
              {waiting}
            </span>
          )}
          {row.owner === 'reception' && row.phone && (
            <a
              href={`tel:${row.phone.replace(/[^\d+]/g, '')}`}
              className="text-[15px] tabular-nums text-ink underline decoration-line-strong underline-offset-[3px]"
            >
              {row.phone}
            </a>
          )}
        </div>
        <p className="mt-1 break-words text-[15px] leading-relaxed text-ink-secondary">
          {kind.text(row)}
          {row.urgent && !isDoctor && <strong className="font-semibold text-danger"> Tell a doctor now.</strong>}
        </p>
      </div>
      {row.mine && (
        <div className="flex flex-wrap gap-2">
          {row.kind === 'follow_up' && (
            <RollButton type="button" className={MAIN_BUTTON} disabled={busy} onClick={onBook}>
              Book a time
            </RollButton>
          )}
          {isDoctor ? (
            <RollButton type="button" className={BUTTON} onClick={onOpen}>Open</RollButton>
          ) : (
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={onFinish}>
              {row.kind === 'cancelled' ? 'I told the patient' : 'I called'}
            </RollButton>
          )}
        </div>
      )}
    </article>
  );
}

/**
 * Everything in the clinic that waits too long, by who should act.
 * onOpen (doctors): opens the page where it can be finished. onBook (reception): books a visit.
 */
export function StuckPanel({ stuck, onOpen, onBook }) {
  const { showToast } = useToast();
  const [only, setOnly] = useState(null); // reception, doctor or patient. null shows all
  const [busy, setBusy] = useState(false);
  const { rows, failed, reload } = stuck;
  const isDoctor = Boolean(onOpen);

  const finish = async (row) => {
    setBusy(true);
    try {
      await (row.kind === 'cancelled' ? api.markTold(row.id) : api.markCalled(row.kind, row.id));
      showToast(`${row.patient} is off your list.`);
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    await reload();
    setBusy(false);
  };
  const open = (row) => (row.example ? showToast('This row is only an example.') : onOpen(stuckKind(row).tab));

  if (!rows) return <EmptyState card loaded={false} failed={failed} failedText="This list could not be loaded." />;

  const others = rows.filter((row) => !row.mine);
  const groups = [
    { key: 'mine', title: 'Your turn', about: 'You can finish these now.', rows: rows.filter((row) => row.mine) },
    {
      key: 'reception', title: 'Reception', about: 'Reception calls these patients.',
      rows: others.filter((row) => row.owner === 'reception'),
    },
    {
      key: 'doctor', title: isDoctor ? 'Other doctors' : 'Doctors', about: 'Only a doctor can finish these.',
      rows: others.filter((row) => row.owner === 'doctor'),
    },
    {
      key: 'patient', title: 'Patients', about: 'The clinic has done its part. The patient has to answer.',
      rows: others.filter((row) => row.owner === 'patient'),
    },
  ]
    .map((group) => ({ ...group, rows: group.rows.filter((row) => !only || row.owner === only) }))
    .filter((group) => group.rows.length);

  return (
    <>
      {failed && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}
      <div role="group" aria-label="Who should act" className="grid grid-cols-3 gap-2.5 md:gap-4">
        {OWNERS.map(([key, label, icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={only === key}
            onClick={() => setOnly(only === key ? null : key)}
            className={`flex cursor-pointer flex-col items-start gap-2 rounded-3xl border p-4 text-left transition md:p-6 ${
              only === key ? 'border-ink bg-active' : 'border-line bg-elevated hover:bg-hover'
            }`}
          >
            <ClinicIcon name={icon} className="h-8 w-8 md:h-9 md:w-9" />
            <span className="font-serif text-[38px] leading-none tracking-[-0.03em] tabular-nums md:text-[52px]">
              {rows.filter((row) => row.owner === key).length}
            </span>
            <span className="text-[14px] font-semibold md:text-[16px]">{label}</span>
          </button>
        ))}
      </div>

      {groups.map((group) => (
        <section key={group.key} className="overflow-hidden rounded-3xl border border-line bg-elevated">
          <div className="border-b border-line px-5 py-4.5 md:px-6">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
              {group.title} ({group.rows.length})
            </h2>
            <p className="mt-0.5 text-[14px] text-ink-muted">{group.about}</p>
          </div>
          {group.rows.map((row) => (
            <Row
              key={`${row.kind}-${row.id}`}
              row={row}
              busy={busy}
              isDoctor={isDoctor}
              onOpen={() => open(row)}
              onBook={() => onBook(row)}
              onFinish={() => finish(row)}
            />
          ))}
        </section>
      ))}
      {!groups.length && (
        <EmptyState
          card
          icon="checklist"
          title="Nothing is stuck"
          text={only ? 'Nothing waits for them right now.' : 'Late tests, unread results, open bookings and visits to book again show up here.'}
        />
      )}
      <p className="text-[14px] text-ink-muted">
        Something is on this page after about a day of waiting. Urgent things come much sooner. It never says what a
        test, a form or a message is about.
      </p>
    </>
  );
}
