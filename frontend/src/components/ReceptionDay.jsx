import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { addDays, dayLabel, statusOf, timeLabel } from '../lib/appointments.js';
import { stuckKind } from '../lib/stuck.js';
import { useToast } from '../context/ToastContext.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000;
const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const VIA = { walk_in: 'Booked at the desk', phone: 'Booked by phone' };

function Phone({ number }) {
  if (!number) return <span className="text-[15px] text-ink-muted">No phone number</span>;
  return (
    <a href={`tel:${number.replace(/[^\d+]/g, '')}`} className="text-[15px] tabular-nums text-ink underline decoration-line-strong underline-offset-[3px]">
      {number}
    </a>
  );
}

function CallRow({ row, busy, onTold }) {
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[16px] font-medium text-ink">{row.patient}</span>
          <Phone number={row.phone} />
        </div>
        <p className="mt-1 break-words text-[15px] text-ink-secondary">
          {row.doctor} cancelled {dayLabel(row.day)}, {timeLabel(row.time)}.{' '}
          {row.clinic_reason ? `Tell the patient: “${row.clinic_reason}”` : 'No reason was given.'}
        </p>
      </div>
      <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onTold(row)}>
        I told the patient
      </RollButton>
    </article>
  );
}

function MissedRow({ row, busy, onCalled, onBook }) {
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[16px] font-medium text-ink">{row.patient}</span>
          <Phone number={row.phone} />
        </div>
        <p className="mt-1 break-words text-[15px] text-ink-secondary">
          {stuckKind(row).text(row)}
        </p>
      </div>
      {row.kind === 'follow_up' && (
        <RollButton type="button" className={BUTTON} disabled={busy} onClick={onBook}>
          Book a time
        </RollButton>
      )}
      <RollButton type="button" className={BUTTON} disabled={busy} onClick={onCalled}>
        I called
      </RollButton>
    </article>
  );
}

function AppointmentRow({ row, busy, onCancel }) {
  const [asking, setAsking] = useState(false);
  const status = statusOf(row.status);
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <div className="w-24 shrink-0 text-[20px] font-semibold tabular-nums text-ink">{timeLabel(row.time)}</div>
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[16px] font-medium text-ink">{row.patient || 'Details hidden'}</span>
          <span className={status.className}>{status.label}</span>
          {row.patient && <Phone number={row.phone} />}
        </div>
        <p className="mt-1 text-[15px] text-ink-secondary">
          {row.doctor} · {VIA[row.booked_via] || 'Booked online'}
          {row.video && ' · Video visit'}
          {!row.patient && ' · This patient has withdrawn consent.'}
        </p>
      </div>
      {row.can_cancel && (
        <div className="flex flex-wrap gap-2">
          {asking ? (
            <>
              <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
                Keep it
              </RollButton>
              <RollButton type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={() => onCancel(row)}>
                Yes, the patient wants to cancel
              </RollButton>
            </>
          ) : (
            <RollButton type="button" className={BUTTON} onClick={() => setAsking(true)}>
              Cancel
            </RollButton>
          )}
        </div>
      )}
    </article>
  );
}

/** Every doctor's appointments, day by day, the patients to call, and who missed something or has
    not booked again. onBook opens the booking page for one of them. */
export function ReceptionDay({ onCalls, onBook }) {
  const { showToast } = useToast();
  const [day, setDay] = useState(null); // null means today
  const [doctor, setDoctor] = useState('');
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api.receptionDay(day);
      setData(next);
      setFailed(false);
      onCalls(next.to_call.length + next.missed.length);
    } catch {
      setFailed(true);
    }
  }, [day, onCalls]);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (work, message) => {
    setBusy(true);
    try {
      await work();
      showToast(message);
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    await load();
    setBusy(false);
  };

  if (!data) return <EmptyState card loaded={false} failed={failed} failedText="Appointments could not be loaded." />;
  const shown = day || data.today;
  const current = data.day === shown; // false while another day is loading
  const doctors = [...new Set(data.appointments.map((row) => row.doctor))].sort();
  const only = doctors.includes(doctor) ? doctor : '';
  const rows = current ? data.appointments.filter((row) => !only || row.doctor === only) : [];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <RollButton type="button" aria-label="Previous day" className={`${BUTTON} max-w-10.5 px-3`} onClick={() => setDay(addDays(shown, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </RollButton>
          <span className="min-w-[150px] text-center text-[17px] font-semibold text-ink">
            {shown === data.today ? 'Today, ' : ''}
            {dayLabel(shown)}
          </span>
          <RollButton type="button" aria-label="Next day" className={`${BUTTON} max-w-10.5 px-3`} onClick={() => setDay(addDays(shown, 1))}>
            <ChevronRight className="h-4 w-4" />
          </RollButton>
          {shown !== data.today && (
            <RollButton type="button" className={BUTTON} onClick={() => setDay(null)}>
              Today
            </RollButton>
          )}
        </div>
        {doctors.length > 1 && (
          <select
            aria-label="Doctor"
            value={only}
            onChange={(e) => setDoctor(e.target.value)}
            className="h-10.5 rounded-full border border-line bg-elevated px-4 text-[15px] text-ink outline-none focus:border-ink"
          >
            <option value="">All doctors</option>
            {doctors.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </div>

      {failed && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}

      {data.to_call.length > 0 && (
        <section className="overflow-hidden rounded-3xl border border-warn-line bg-elevated">
          <div className="border-b border-warn-line bg-warn-soft px-5 py-4.5 md:px-6">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-warn">
              Please call ({data.to_call.length})
            </h2>
            <p className="mt-0.5 text-[14px] text-warn">
              The doctor or the clinic cancelled. These patients have no account, so nobody has told them yet.
            </p>
          </div>
          {data.to_call.map((row) => (
            <CallRow
              key={row.id}
              row={row}
              busy={busy}
              onTold={() => run(() => api.markTold(row.id), `${row.patient} is off the list.`)}
            />
          ))}
        </section>
      )}

      {data.missed.length > 0 && (
        <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
          <div className="border-b border-line px-5 py-4.5 md:px-6">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">
              Missed something, or not booked again ({data.missed.length})
            </h2>
            <p className="mt-0.5 text-[14px] text-ink-muted">
              A short call can help. Do not talk about the reason or the result. If the patient feels unwell,
              tell a doctor at once, or 112 in an emergency.
            </p>
          </div>
          {data.missed.map((row) => (
            <MissedRow
              key={row.id}
              row={row}
              busy={busy}
              onBook={() => onBook(row)}
              onCalled={() => run(() => api.markCalled(row.kind, row.id), `${row.patient} is off the list.`)}
            />
          ))}
        </section>
      )}

      <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
        <h2 className="border-b border-line px-5 py-4.5 md:px-6 text-[17px] font-semibold tracking-[-0.02em] text-ink">
          {only || 'All doctors'}
          {current ? ` (${rows.length})` : ''}
        </h2>
        {rows.map((row) => (
          <AppointmentRow
            key={row.id}
            row={row}
            busy={busy}
            onCancel={() => run(() => api.cancelForPatient(row.id), 'Appointment cancelled.')}
          />
        ))}
        {!rows.length && (
          <EmptyState
            loaded={current}
            failed={failed}
            icon="calendar"
            title="No appointments on this day"
            text="Bookings from the website, the phone and the desk show up here."
          />
        )}
      </section>
    </>
  );
}
