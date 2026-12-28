import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { timeLabel } from '../lib/appointments.js';
import { PREGNANCY_LABEL, WARNING_LABEL } from '../lib/safety.js';
import { minutesBetween, notDueYet, sortToday, waitText } from '../lib/today.js';
import { formatDate } from '../lib/utils.js';
import { ClinicIcon } from './ClinicIcon.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const MESSAGES_SHOWN = 3;
const CARD = 'rounded-3xl border border-line bg-elevated p-5 md:p-6';
const CARD_TITLE = 'text-[17px] font-semibold tracking-[-0.015em]';
const LINK = 'cursor-pointer font-medium underline underline-offset-[3px] hover:no-underline';
const PILL = 'rounded-full border px-3 py-0.5 text-[13px] font-semibold';
const SHAPE =
  'h-10.5 cursor-pointer rounded-full px-4.5 text-[14px] font-semibold transition disabled:cursor-default disabled:opacity-50';
const BUTTON = `${SHAPE} border border-line bg-elevated text-ink hover:bg-hover`;
const MAIN_BUTTON = `${SHAPE} bg-action text-action-ink hover:bg-action-hover`;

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
        With {patient.called_by || 'a doctor'}, {waitText(minutesBetween(patient.called_at))}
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

function Token({ patient, large = false }) {
  return (
    <div className="shrink-0 text-center">
      <div className="text-[13px] font-medium">{patient.from_earlier_day ? 'Yesterday' : 'Token'}</div>
      <div className={`font-serif leading-none tabular-nums tracking-[-0.03em] ${large ? 'text-[64px] md:text-[84px]' : 'text-[42px]'}`}>
        {patient.token ?? '–'}
      </div>
    </div>
  );
}

/** What the doctor must know before the patient comes in. */
function Facts({ patient }) {
  return (
    <>
      {patient.safety_flags.length > 0 && (
        <p className="mt-1 font-semibold">
          {patient.safety_flags.map((flag) => WARNING_LABEL[flag] || flag).join(', ')}
        </p>
      )}
      <p className="mt-1 text-[14px]">
        {[
          `For ${patient.duration_days} ${patient.duration_days === 1 ? 'day' : 'days'}`,
          ['pregnant', 'after_birth'].includes(patient.pregnancy_status) && PREGNANCY_LABEL[patient.pregnancy_status],
          patient.appointment &&
            `${patient.appointment.video ? 'Video visit' : 'Appointment'} at ${timeLabel(patient.appointment.time)} with ${patient.appointment.doctor}`,
        ].filter(Boolean).join(' · ')}
      </p>
      {patient.appointment?.in_room && patient.status !== 'done' && (
        <p className="mt-1 text-[14px] font-semibold">In the video room now</p>
      )}
      {patient.ai_check === 'unavailable' && (
        <p className="mt-1 text-[14px] font-medium">
          The AI safety check did not run. Only the fixed rules were used.
        </p>
      )}
    </>
  );
}

/** The patient in the room, or the next one to call in. */
function BigPatient({ patient, busy, onMove, onOpenNotes, onVideo }) {
  const video = patient.appointment?.can_join;
  const here = patient.status === 'with_doctor';
  const minutes = waitText(minutesBetween(here ? patient.called_at : patient.waiting_since));
  return (
    <article className="rounded-[28px] bg-action p-5 text-action-ink md:p-8">
      <div className="flex items-start gap-5 md:gap-7">
        <Token patient={patient} large />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[16px]">
            {here ? `With you now, for ${minutes}` : `Next patient, waiting ${minutes}`}
            {patient.urgent && <span className="rounded-full bg-danger-soft px-3 py-0.5 text-[13px] font-semibold text-danger">Urgent</span>}
          </p>
          <h2 className="mt-1 break-words font-serif text-[clamp(26px,2.9vw,40px)] leading-[1.12] tracking-[-0.02em]">
            {patient.patient}, {patient.age_years} years
          </h2>
          <p className="mt-2.5 break-words text-[17px] leading-relaxed">“{patient.main_concern}”</p>
          <Facts patient={patient} />
        </div>
      </div>
      <div className="mt-6 flex flex-wrap gap-2.5">
        {here ? (
          <>
            {video && <RollButton type="button" className={BUTTON} onClick={onVideo}>Open video</RollButton>}
            <RollButton type="button" className={BUTTON} onClick={onOpenNotes}>Open notes</RollButton>
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMove(patient, 'done')}>
              Finish the visit
            </RollButton>
            <button
              type="button"
              disabled={busy}
              onClick={() => onMove(patient, 'waiting')}
              className={`min-h-10.5 px-2 text-[14px] ${LINK}`}
            >
              Back to waiting
            </button>
          </>
        ) : (
          <>
            {video ? (
              <RollButton type="button" className={BUTTON} onClick={onVideo}>Open video</RollButton>
            ) : (
              <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMove(patient, 'call')}>
                Call in
              </RollButton>
            )}
            <button type="button" onClick={onOpenNotes} className={`min-h-10.5 px-2 text-[14px] ${LINK}`}>
              Open notes
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function PatientRow({ patient, busy, onMove, onOpenNotes, onVideo }) {
  const video = patient.status !== 'done' && patient.appointment?.can_join;
  const { status } = patient;
  const urgent = patient.urgent && status !== 'done';
  return (
    <article
      className={`grid grid-cols-[60px_minmax(0,1fr)] items-center gap-x-5 gap-y-3 lg:grid-cols-[72px_minmax(0,1fr)_auto] ${
        urgent
          ? 'rounded-3xl border border-danger-line bg-danger-soft p-5 text-danger md:px-6'
          : 'border-t border-line-subtle py-5 text-ink'
      }`}
    >
      <Token patient={patient} />
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          {patient.urgent && <span className={`${PILL} border-[#b42318] bg-[#b42318] text-white`}>Urgent</span>}
          <StatusPill patient={patient} />
        </div>
        <h3 className="mt-1.5 break-words text-[17px] font-semibold">
          {patient.patient}, {patient.age_years} years
        </h3>
        <p className="line-clamp-3 break-words text-[16px] leading-relaxed">“{patient.main_concern}”</p>
        <div className={urgent ? '' : 'text-ink-secondary'}>
          <Facts patient={patient} />
        </div>
      </div>
      <div className={`col-span-2 flex flex-wrap gap-2 ${status === 'waiting' ? 'lg:col-span-1' : 'lg:col-start-2'}`}>
        <RollButton type="button" className={BUTTON} onClick={onOpenNotes}>Open notes</RollButton>
        {status !== 'waiting' && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMove(patient, 'waiting')}>
            Back to waiting
          </RollButton>
        )}
        {video && (
          <RollButton type="button" className={urgent ? MAIN_BUTTON : BUTTON} onClick={onVideo}>
            Open video
          </RollButton>
        )}
        {status === 'waiting' && !video && (
          <RollButton
            type="button"
            className={urgent ? MAIN_BUTTON : BUTTON}
            disabled={busy}
            onClick={() => onMove(patient, 'call')}
          >
            Call in
          </RollButton>
        )}
        {status === 'with_doctor' && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onMove(patient, 'done')}>
            Finish the visit
          </RollButton>
        )}
      </div>
    </article>
  );
}

function Messages({ concerns, onOpen }) {
  const { rows, failed } = concerns;
  const unread = (rows || []).filter((row) => !row.read_at);
  return (
    <section className={CARD}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 className={CARD_TITLE}>Patient messages</h2>
        <button type="button" onClick={onOpen} className={`text-[14.5px] ${LINK}`}>
          {unread.length > MESSAGES_SHOWN ? `See all (${unread.length})` : 'See all'}
        </button>
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-[14.5px] font-medium text-danger">
          {rows ? 'Could not refresh. Messages may be missing here.' : 'Messages could not be loaded.'}
        </p>
      )}
      {!unread.length && !failed && (
        <p className="mt-2 text-[15px] text-ink-secondary">{rows ? 'No new messages.' : 'Loading…'}</p>
      )}
      {unread.slice(0, MESSAGES_SHOWN).map((row) => (
        <article key={row.id} className="mt-4 border-t border-line-subtle pt-4">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-semibold">{row.patient}</h3>
            {row.urgent && <span className={`${PILL} border-[#b42318] bg-[#b42318] text-white`}>Urgent</span>}
            <span className="text-[14px] text-ink-muted">{formatDate(row.sent_at)}</span>
          </div>
          <p lang="" className="mt-1.5 line-clamp-4 break-words font-serif text-[20px] leading-[1.38]">“{row.text}”</p>
          {row.medicines.length > 0 && (
            <p className="mt-1.5 text-[14px] text-ink-secondary">Prescribed here: {row.medicines.join(', ')}</p>
          )}
          <RollButton type="button" className={`mt-3 ${BUTTON}`} onClick={onOpen}>
            Read and answer
          </RollButton>
        </article>
      ))}
    </section>
  );
}

/**
 * The first page of a doctor: who is in the room, who is next, and what else waits.
 * toCheck: [{ key, label, icon, count }], the pages that a doctor looks at between patients.
 */
export function TodayPanel({ today, booked, concerns, toCheck, onOpen, onOpenBrief, onVideo }) {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const { patients, loaded, failed, reload } = today;
  const { big, urgent, others, done } = sortToday(patients);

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

  const show = (Row) => (patient) => (
    <Row
      key={patient.intake_id}
      patient={patient}
      busy={busyId === patient.intake_id}
      onMove={move}
      onOpenNotes={() => onOpenBrief(patient.intake_id)}
      onVideo={() => onVideo(patient)}
    />
  );
  const listTitle = () => {
    if (big.length || urgent.length) return 'After that';
    return others.length && others.every((p) => p.status === 'with_doctor') ? 'With another doctor' : 'Waiting';
  };
  const nobody = !big.length && !urgent.length && !others.length;

  return (
    <>
      {failed && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          {loaded ? 'Could not refresh. This list may be out of date.' : 'The list of patients could not be loaded.'}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {big.map(show(BigPatient))}
          {urgent.map(show(PatientRow))}
          {(nobody || others.length > 0 || done.length > 0) && (
            <section className={`${CARD} pb-1 md:pb-1`}>
              <h2 className={`${CARD_TITLE} pb-4`}>{listTitle()}</h2>
              {nobody && (
                <div className="border-t border-line-subtle">
                  <EmptyState
                    loaded={loaded}
                    failed={failed}
                    icon="people"
                    title="Nobody is waiting"
                    text="A patient shows up here as soon as their health form comes in."
                  />
                </div>
              )}
              {!nobody && !others.length && (
                <p className="border-t border-line-subtle py-5 text-[15px] text-ink-secondary">Nobody else is waiting.</p>
              )}
              {others.map(show(PatientRow))}
              {done.length > 0 && (
                <div className="border-t border-line-subtle py-4">
                  <button type="button" aria-expanded={showDone} onClick={() => setShowDone(!showDone)} className={`text-[15px] ${LINK}`}>
                    {showDone ? 'Hide' : 'Show'} the {done.length === 1 ? 'patient who is' : `${done.length} patients who are`} done
                  </button>
                </div>
              )}
              {showDone && done.map(show(PatientRow))}
            </section>
          )}
          {loaded && (
            <p className="px-1 text-[14px] text-ink-secondary">
              Urgent patients come first, then who has waited longest. This list updates every 15 seconds.
            </p>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Messages concerns={concerns} onOpen={() => onOpen('concerns')} />
          <section className={CARD}>
            <h2 className={CARD_TITLE}>To check when you are free</h2>
            <div className="mt-3">
              {toCheck.map(({ key, label, icon, count }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onOpen(key)}
                  className="group flex min-h-14 w-full cursor-pointer items-center gap-3.5 border-t border-line-subtle py-2 text-left font-semibold"
                >
                  <ClinicIcon name={icon} className="h-7.5 w-7.5" />
                  <span className="min-w-0 flex-1 group-hover:underline">{label}</span>
                  {count > 0 ? (
                    <span className="min-w-6 rounded-full bg-action px-1.5 py-0.5 text-center text-[12.5px] tabular-nums text-action-ink">
                      {count}
                    </span>
                  ) : (
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" />
                  )}
                </button>
              ))}
            </div>
            {booked.today + booked.later > 0 && (
              <p className="border-t border-line-subtle pt-4 text-[14.5px] leading-relaxed text-ink-secondary">
                {booked.today} booked today without a form yet, and {booked.later} on later days. They join
                the list when they send their form. For a patient without an account, press Start visit under{' '}
                <button type="button" onClick={() => onOpen('schedule')} className={LINK}>Appointments</button>.
              </p>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
