import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { PREGNANCY_LABEL, WARNING_LABEL } from '../lib/safety.js';
import { minutesBetween, waitText } from '../lib/today.js';
import { formatDate } from '../lib/utils.js';
import { timeLabel } from '../lib/appointments.js';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';
const PILL = 'rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium';

// Someone who sent the form early is not waiting until the booked time comes.
const notDueYet = (patient) => new Date(patient.waiting_since).getTime() > Date.now();

function StatusPill({ patient }) {
  if (patient.status === 'done') {
    return (
      <span className={`${PILL} border-success-line bg-success-soft text-success`}>
        Done {formatDate(patient.done_at)}
      </span>
    );
  }
  if (patient.status === 'with_doctor') {
    return (
      <span className={`${PILL} border-line-strong bg-active text-ink`}>
        With {patient.called_by || 'doctor'} · {waitText(minutesBetween(patient.called_at))}
      </span>
    );
  }
  if (notDueYet(patient)) {
    return <span className={`${PILL} border-line bg-subtle text-ink-secondary`}>Not due yet</span>;
  }
  return (
    <span className={`${PILL} border-warn-line bg-warn-soft text-warn`}>
      Waiting {waitText(minutesBetween(patient.waiting_since))}
    </span>
  );
}

function PatientRow({ patient, busy, onMove, onOpenBrief }) {
  const { status, urgent } = patient;
  const active = status !== 'done';
  return (
    <article
      className={`flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-l-4 border-b-line px-5 py-4 last:border-b-0 ${
        urgent && active ? 'border-l-danger bg-danger-soft' : 'border-l-transparent'
      }`}
    >
      <div className="w-14 shrink-0 text-center">
        <div className="text-[11px] font-medium text-ink-muted">
          {patient.from_earlier_day ? 'Yesterday' : 'Token'}
        </div>
        <div className="text-[28px] font-semibold leading-tight tabular-nums text-ink">
          {patient.token ?? '–'}
        </div>
      </div>
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {urgent && (
            <span className={`${PILL} border-danger bg-elevated font-semibold text-danger`}>Urgent</span>
          )}
          <StatusPill patient={patient} />
          <span className="text-[12.5px] text-ink-secondary">
            {patient.patient} · {patient.age_years} years · for {patient.duration_days} day(s)
          </span>
        </div>
        {patient.appointment && (
          <p className="mt-1.5 text-[12.5px] font-medium text-ink">
            Appointment at {timeLabel(patient.appointment.time)} with {patient.appointment.doctor}
          </p>
        )}
        <p className="mt-1.5 line-clamp-3 break-words text-[14px] text-ink">
          “{patient.main_concern}”
        </p>
        {patient.safety_flags.length > 0 && (
          <p className="mt-1 text-[12.5px] font-medium text-danger">
            {patient.safety_flags.map((flag) => WARNING_LABEL[flag] || flag).join(', ')}
          </p>
        )}
        {['pregnant', 'after_birth'].includes(patient.pregnancy_status) && (
          <p className="mt-1 text-[12.5px] text-ink-secondary">
            {PREGNANCY_LABEL[patient.pregnancy_status]}
          </p>
        )}
        {patient.ai_check === 'unavailable' && (
          <p className="mt-1 text-[12.5px] text-warn">
            The AI safety check did not run. Only the fixed rules were used.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <RollButton type="button" className={BUTTON} onClick={() => onOpenBrief(patient.intake_id)}>
          Open brief
        </RollButton>
        {status !== 'waiting' && (
          <RollButton
            type="button"
            className={BUTTON}
            disabled={busy}
            onClick={() => onMove(patient, 'waiting')}
          >
            Back to waiting
          </RollButton>
        )}
        {status === 'waiting' && (
          <RollButton
            type="button"
            className={MAIN_BUTTON}
            disabled={busy}
            onClick={() => onMove(patient, 'call')}
          >
            Call in
          </RollButton>
        )}
        {status === 'with_doctor' && (
          <RollButton
            type="button"
            className={MAIN_BUTTON}
            disabled={busy}
            onClick={() => onMove(patient, 'done')}
          >
            Done
          </RollButton>
        )}
      </div>
    </article>
  );
}

export function TodayPanel({ today, booked, onOpenBrief, onOpenSchedule }) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState(null);
  const { patients, loaded, failed, reload } = today;

  const waiting = patients.filter((p) => p.status === 'waiting');
  const done = patients.filter((p) => p.status === 'done');
  const active = patients.filter((p) => p.status !== 'done');
  const longest = Math.max(0, ...waiting.map((p) => minutesBetween(p.waiting_since)));

  const move = async (patient, step) => {
    setBusyId(patient.intake_id);
    try {
      await api.movePatient(patient.intake_id, step);
    } catch (err) {
      showToast(err.message || 'Could not update this patient.', 'danger');
    }
    await reload(); // also after a failure: another doctor may have changed it
    setBusyId(null);
  };

  const rows = (list) =>
    list.map((patient) => (
      <PatientRow
        key={patient.intake_id}
        patient={patient}
        busy={busyId === patient.intake_id}
        onMove={move}
        onOpenBrief={onOpenBrief}
      />
    ));

  return (
    <>
      <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-elevated sm:grid-cols-4">
        {[
          ['Waiting', waiting.length],
          ['With doctor', active.length - waiting.length],
          ['Done', done.length],
          ['Longest wait', waiting.length ? waitText(longest) : '–'],
        ].map(([label, value]) => (
          <div key={label} className="px-6 py-5">
            <div className="text-[12px] font-medium text-ink-muted">{label}</div>
            <div className="mt-1.5 text-[24px] font-medium leading-none tabular-nums text-ink">
              {loaded ? value : '–'}
            </div>
          </div>
        ))}
      </div>

      {failed && (
        <p
          role="alert"
          className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger"
        >
          Could not refresh. This list may be out of date.
        </p>
      )}

      {booked.requests > 0 && (
        <button
          type="button"
          onClick={onOpenSchedule}
          className="w-full cursor-pointer rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-left text-[13px] font-medium text-warn"
        >
          {booked.requests === 1
            ? '1 booking is waiting for your answer.'
            : `${booked.requests} bookings are waiting for your answer.`}{' '}
          <span className="underline">Accept or reject</span>
        </button>
      )}
      {booked.today + booked.later > 0 && (
        <button
          type="button"
          onClick={onOpenSchedule}
          className="w-full cursor-pointer rounded-xl border border-line bg-elevated px-4 py-3 text-left text-[13px] text-ink transition hover:bg-hover"
        >
          Your bookings: <strong className="font-semibold">{booked.today} today</strong> without a
          form yet, and <strong className="font-semibold">{booked.later} on later days</strong>.
          Patients join this list when they send their form. For a patient without an account, press
          Start visit under Appointments.{' '}
          <span className="font-medium underline">Show appointments</span>
        </button>
      )}

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Now</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            Urgent patients come first. Then booked times and walk-ins, by who has waited longest.
            Updates every 15 seconds.
          </p>
        </div>
        {active.length ? (
          rows(active)
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Users className="h-5 w-5 text-ink-muted" />
            <p className="text-[13px] text-ink-secondary">
              {loaded ? 'Nobody is waiting.' : failed ? 'The list could not be loaded.' : 'Loading…'}
            </p>
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Done today
          </h2>
          {rows(done)}
        </section>
      )}
    </>
  );
}
