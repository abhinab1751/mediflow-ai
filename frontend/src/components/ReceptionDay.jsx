import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { addDays, dayLabel, statusOf, timeLabel } from '../lib/appointments.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000;
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const VIA = { walk_in: 'Booked at the desk', phone: 'Booked by phone' };

function Phone({ number }) {
  if (!number) return <span className="text-[13px] text-ink-muted">No phone number</span>;
  return (
    <a href={`tel:${number.replace(/[^\d+]/g, '')}`} className="text-[13px] tabular-nums text-ink underline decoration-line-strong underline-offset-[3px]">
      {number}
    </a>
  );
}

function CallRow({ row, busy, onTold }) {
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[14px] font-medium text-ink">{row.patient}</span>
          <Phone number={row.phone} />
        </div>
        <p className="mt-1 break-words text-[13px] text-ink-secondary">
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

function MissedRow({ row, busy, onCalled }) {
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[14px] font-medium text-ink">{row.patient}</span>
          <Phone number={row.phone} />
        </div>
        <p className="mt-1 break-words text-[13px] text-ink-secondary">
          {row.kind === 'visit'
            ? `Did not come to ${row.doctor} on ${dayLabel(row.day)}, ${timeLabel(row.time)}. Ask if they want a new time.`
            : `A test for ${row.doctor} was due by ${dayLabel(row.day)}, and no result has come in. For questions about it, ask ${row.doctor}.`}
        </p>
      </div>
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
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="w-24 shrink-0 text-[18px] font-semibold tabular-nums text-ink">{timeLabel(row.time)}</div>
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-[14px] font-medium text-ink">{row.patient || 'Details hidden'}</span>
          <span className={status.className}>{status.label}</span>
          {row.patient && <Phone number={row.phone} />}
        </div>
        <p className="mt-1 text-[13px] text-ink-secondary">
          {row.doctor} · {VIA[row.booked_via] || 'Booked online'}
          {!row.patient && ' · This patient has withdrawn consent.'}
        </p>
      </div>
      {row.can_cancel && (
        <div className="flex gap-2">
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

/** Every doctor's appointments, day by day, the patients to call, and who missed something. */
export function ReceptionDay({ onCalls }) {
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

  if (!data) {
    return (
      <p className="text-[13px] text-ink-secondary">
        {failed ? 'Appointments could not be loaded.' : 'Loading…'}
      </p>
    );
  }
  const shown = day || data.today;
  const current = data.day === shown; // false while another day is loading
  const doctors = [...new Set(data.appointments.map((row) => row.doctor))].sort();
  const only = doctors.includes(doctor) ? doctor : '';
  const rows = current ? data.appointments.filter((row) => !only || row.doctor === only) : [];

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
        {doctors.length > 1 && (
          <select
            aria-label="Doctor"
            value={only}
            onChange={(e) => setDoctor(e.target.value)}
            className="h-9 rounded-lg border border-line bg-elevated px-3 text-[13px] text-ink outline-none focus:border-ink"
          >
            <option value="">All doctors</option>
            {doctors.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        )}
      </div>

      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}

      {data.to_call.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-warn-line bg-elevated">
          <div className="border-b border-warn-line bg-warn-soft px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-warn">
              Please call ({data.to_call.length})
            </h2>
            <p className="mt-0.5 text-[12.5px] text-warn">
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
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
              Missed a visit or a test ({data.missed.length})
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              A short call can help. Do not talk about the reason or the result. If the patient feels unwell,
              tell a doctor at once, or 112 in an emergency.
            </p>
          </div>
          {data.missed.map((row) => (
            <MissedRow
              key={row.id}
              row={row}
              busy={busy}
              onCalled={() => run(() => api.markCalled(row.kind, row.id), `${row.patient} is off the list.`)}
            />
          ))}
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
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
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <CalendarDays className="h-5 w-5 text-ink-muted" />
            <p className="text-[13px] text-ink-secondary">
              {current ? 'No appointments on this day.' : 'Loading…'}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
