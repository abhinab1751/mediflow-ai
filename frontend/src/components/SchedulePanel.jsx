import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { addDays, dayLabel, statusOf, timeLabel } from '../lib/appointments.js';
import { DeskVisitForm } from './DeskVisitForm.jsx';
import { HoursForm } from './HoursForm.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';
import { VideoTag } from './VisitKind.jsx';

const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const REFRESH_MS = 30000;

function RequestRow({ row, busy, onMark, onOpen }) {
  const [reason, setReason] = useState(null); // null: not rejecting
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <button type="button" onClick={() => onOpen(row.day)} className="w-28 shrink-0 cursor-pointer text-left" title="Open this day">
        <span className="block text-[12.5px] text-ink-secondary underline">{dayLabel(row.day)}</span>
        <span className="block text-[18px] font-semibold tabular-nums text-ink">{timeLabel(row.time)}</span>
      </button>
      <div className="min-w-[200px] flex-1">
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{row.patient || 'Details hidden'}</span>
          <VideoTag row={row} />
        </span>
        <p className="mt-1 break-words text-[13px] text-ink-secondary">
          {row.reason ? `“${row.reason}”` : 'This patient has withdrawn consent.'}
        </p>
      </div>
      {reason === null ? (
        <div className="flex gap-2">
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => setReason('')}>
            Reject
          </RollButton>
          <RollButton
            type="button"
            className="h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            disabled={busy || !row.patient}
            onClick={() => onMark(row, 'accept')}
          >
            Accept
          </RollButton>
        </div>
      ) : (
        <div className="flex w-full flex-wrap items-center gap-2">
          <input
            aria-label="Reason for the patient (optional)"
            autoFocus
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for the patient (optional), e.g. please see a skin doctor"
            className="h-9 min-w-[240px] flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink outline-none placeholder:text-ink-muted focus:border-ink"
          />
          <RollButton type="button" className={BUTTON} onClick={() => setReason(null)}>
            Go back
          </RollButton>
          <RollButton
            type="button"
            className={`${BUTTON} text-danger`}
            disabled={busy}
            onClick={() => onMark(row, 'reject', reason.trim())}
          >
            Reject booking
          </RollButton>
        </div>
      )}
    </article>
  );
}

function BookedRow({ row, busy, onMark, onOpenBrief, onStart, onVideo }) {
  const [asking, setAsking] = useState(false);
  const status = statusOf(row.status);
  const open = row.status === 'booked' || row.status === 'past';
  const marked = row.status === 'no_show' || (row.status === 'done' && !row.intake_id);
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="w-24 shrink-0">
        <div className="text-[18px] font-semibold tabular-nums text-ink">{timeLabel(row.time)}</div>
        <div className="text-[12px] text-ink-muted">{row.minutes} min</div>
      </div>
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{row.patient || 'Details hidden'}</span>
          <span className={status.className}>{status.label}</span>
          <VideoTag row={row} />
          {row.in_room && <span className="text-[12.5px] font-medium text-success">In the video room now</span>}
          {row.token && <span className="text-[12.5px] text-ink-secondary">Token {row.token}</span>}
          {row.booked_via && (
            <span className="text-[12.5px] text-ink-secondary">
              By reception, {row.booked_via === 'phone' ? 'on the phone' : 'at the desk'}
            </span>
          )}
        </div>
        <p className="mt-1 break-words text-[13px] text-ink-secondary">
          {row.reason ? `“${row.reason}”` : 'This patient has withdrawn consent.'}
        </p>
        {!row.has_account && open && (
          <p className="mt-1 text-[12.5px] text-ink-muted">
            No MediFlow account, so no health form will come.{' '}
            {row.can_start
              ? 'When the patient is with you, press Start visit.'
              : row.status === 'booked' && 'You can start the visit here on the day.'}
            {!row.started && ' If you cancel, reception is asked to call this patient.'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {row.can_join && (
          <RollButton
            type="button"
            className="h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90"
            onClick={() => onVideo(row)}
          >
            Open video
          </RollButton>
        )}
        {row.intake_id && (
          <RollButton type="button" className={BUTTON} onClick={() => onOpenBrief(row.intake_id)}>
            Open notes
          </RollButton>
        )}
        {row.can_start && !asking && (
          <RollButton
            type="button"
            className="h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90"
            onClick={() => onStart(row)}
          >
            Start visit
          </RollButton>
        )}
        {open && !asking && (
          <>
            {!row.started && (
              <RollButton type="button" className={BUTTON} onClick={() => setAsking(true)}>
                Cancel
              </RollButton>
            )}
            {row.started && (
              <>
                <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'no_show')}>
                  Did not come
                </RollButton>
                <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'done')}>
                  Done
                </RollButton>
              </>
            )}
          </>
        )}
        {open && asking && (
          <>
            <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
              Keep it
            </RollButton>
            <RollButton
              type="button"
              className={`${BUTTON} text-danger`}
              disabled={busy}
              onClick={() => onMark(row, 'cancel')}
            >
              Yes, cancel
            </RollButton>
          </>
        )}
        {marked && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMark(row, 'booked')}>
            Undo
          </RollButton>
        )}
      </div>
    </article>
  );
}

function ComingUp({ days, onOpen }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Coming up</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          Bookings on other days. Select a day to open it.
        </p>
      </div>
      {days.length ? (
        days.map(({ day, count, first }) => (
          <button
            key={day}
            type="button"
            onClick={() => onOpen(day)}
            className="flex w-full cursor-pointer flex-wrap items-center gap-x-5 gap-y-1 border-b border-line px-6 py-3.5 text-left transition last:border-b-0 hover:bg-hover"
          >
            <span className="w-24 shrink-0 text-[14px] font-semibold text-ink">{dayLabel(day)}</span>
            <span className="w-20 shrink-0 text-[13px] text-ink">{count} booked</span>
            <span className="min-w-0 flex-1 break-words text-[13px] text-ink-secondary">
              {first.map((p) => `${timeLabel(p.time)} ${p.patient || '(details hidden)'}`).join(', ')}
              {count > first.length && ` and ${count - first.length} more`}
            </span>
          </button>
        ))
      ) : (
        <p className="px-6 py-4 text-[13px] text-ink-secondary">No bookings on other days.</p>
      )}
    </section>
  );
}

/** One doctor's own appointments, day by day. */
export function SchedulePanel({ onOpenBrief, onVideo }) {
  const { showToast } = useToast();
  const [day, setDay] = useState(null); // null means today
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [visiting, setVisiting] = useState(null); // the row of a patient without an account
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api.schedule(day);
      setData(next);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [day]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (action, fallback) => {
    setBusy(true);
    try {
      await action();
    } catch (err) {
      showToast(err.message || fallback, 'danger');
    }
    await load();
    setBusy(false);
  };

  const mark = (row, step, reason) =>
    run(() => api.markAppointment(row.id, step, reason), 'Could not update this.');

  if (!data) return <EmptyState card loaded={false} failed={failed} failedText="Appointments could not be loaded." />;
  if (!data.hours || editing) {
    return (
      <HoursForm
        hours={data.hours}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          load();
        }}
      />
    );
  }

  if (visiting) {
    return (
      <DeskVisitForm
        row={visiting}
        onClose={() => {
          setVisiting(null);
          load();
        }}
        onStarted={onOpenBrief}
      />
    );
  }

  const shown = day || data.today;
  const current = data.day === shown; // false while another day is loading
  const rows = current ? data.appointments : [];
  const count = (...states) => rows.filter((r) => states.includes(r.status)).length;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <RollButton type="button" aria-label="Previous day" className={`${BUTTON} px-2.5`} onClick={() => setDay(addDays(shown, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </RollButton>
          <span className="min-w-[150px] text-center text-[15px] font-semibold text-ink">
            {shown === data.today ? 'Today, ' : ''}
            {dayLabel(shown)}
          </span>
          <RollButton type="button" aria-label="Next day" className={`${BUTTON} px-2.5`} onClick={() => setDay(addDays(shown, 1))}>
            <ChevronRight className="h-4 w-4" />
          </RollButton>
          {shown !== data.today && (
            <RollButton type="button" className={BUTTON} onClick={() => setDay(null)}>
              Today
            </RollButton>
          )}
        </div>
        <div className="flex gap-2">
          {shown >= data.today && current && (
            <RollButton
              type="button"
              className={BUTTON}
              disabled={busy}
              onClick={() =>
                run(() => api.setDayOff(shown, !data.day_off), 'Could not change this day.')
              }
            >
              {data.day_off ? 'Open this day again' : 'Take this day off'}
            </RollButton>
          )}
          <RollButton type="button" className={BUTTON} onClick={() => setEditing(true)}>
            Change hours
          </RollButton>
        </div>
      </div>

      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}
      {current && data.day_off && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          You are off on this day, so nobody can book it.
          {count('booked', 'requested') > 0 && ' Patients who booked before are still here. Cancel or reject them so that they are told.'}
        </p>
      )}
      {!api.isLive() && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          Demo mode. You are {data.hours.display_name}, and you only see bookings made for this
          doctor in demo mode in this same browser. Bookings made with a real account are not shown.
        </p>
      )}
      {!data.hours.accepting && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          Patients cannot book you online. Reception still can. You can switch it on under Change hours.
        </p>
      )}

      {data.requests.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-warn-line bg-elevated">
          <div className="border-b border-warn-line bg-warn-soft px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-warn">
              Waiting for your answer ({data.requests.length})
            </h2>
            <p className="mt-0.5 text-[12.5px] text-warn">
              New bookings on any day. The time is held until you answer or the time passes.
            </p>
          </div>
          {data.requests.map((row) => (
            <RequestRow key={row.id} row={row} busy={busy} onMark={mark} onOpen={setDay} />
          ))}
        </section>
      )}

      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-elevated sm:grid-cols-4">
        {[
          ['Booked', rows.length - count('requested', 'expired')],
          ['Form sent', count('form_sent', 'with_doctor')],
          ['Did not come', count('no_show')],
          ['Free times left', data.free],
        ].map(([label, value]) => (
          <div key={label} className="px-6 py-5">
            <div className="text-[12px] font-medium text-ink-muted">{label}</div>
            <div className="mt-1.5 text-[24px] font-medium leading-none tabular-nums text-ink">
              {current ? value : '–'}
            </div>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
            {data.hours.display_name}
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            On the day, patients who send their form also appear in Today&apos;s patients.
          </p>
        </div>
        {rows.length ? (
          rows.map((row) => (
            <BookedRow
              key={row.id}
              row={row}
              busy={busy}
              onOpenBrief={onOpenBrief}
              onStart={setVisiting}
              onVideo={onVideo}
              onMark={mark}
            />
          ))
        ) : (
          <EmptyState
            loaded={current}
            failed={failed}
            icon="calendar"
            title="No appointments on this day"
            text="New bookings show up here by themselves."
          />
        )}
      </section>

      <ComingUp days={data.coming_up} onOpen={setDay} />
    </>
  );
}
