import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { dayLabel, statusOf, timeLabel } from '../lib/appointments.js';
import { DEPARTMENTS, languageList, nextDay } from '../lib/departments.js';
import { pickedTime } from '../lib/pickedTime.js';
import { DoctorPhoto } from './DoctorCard.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';
import { VideoTag, VisitKind } from './VisitKind.jsx';

const REFRESH_MS = 30000;
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';
const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';

function AppointmentRow({ row, busy, onCancel, onSendForm, onVideo }) {
  const [asking, setAsking] = useState(false);
  const status = statusOf(row.status);
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="w-28 shrink-0">
        <div className="text-[12.5px] text-ink-secondary">{dayLabel(row.day)}</div>
        <div className="text-[18px] font-semibold tabular-nums text-ink">{timeLabel(row.time)}</div>
      </div>
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{row.doctor}</span>
          <span className="text-[12.5px] text-ink-secondary">{row.speciality}</span>
          <span className={status.className}>
            {{ clinic: 'Cancelled by the clinic', rejected: 'Not accepted' }[row.cancelled_by] ||
              status.label}
          </span>
          <VideoTag row={row} />
        </div>
        <p className="mt-1 break-words text-[13px] text-ink-secondary">“{row.reason}”</p>
        {row.status === 'requested' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            The doctor has not answered yet. This time is held for you. If you feel worse, do not
            wait: call 112 or see a doctor.
          </p>
        )}
        {row.status === 'expired' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            The clinic did not answer in time. Please book another time or call the clinic.
          </p>
        )}
        {['clinic', 'rejected'].includes(row.cancelled_by) && (
          <p className="mt-1.5 break-words text-[12.5px] text-ink">
            {row.clinic_reason ? `From the clinic: “${row.clinic_reason}”.` : 'The clinic gave no reason.'}{' '}
            You can book another time. If you feel worse, do not wait: call 112 or see a doctor.
          </p>
        )}
        {row.can_send_form && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            Your appointment is today. Send your health form so the doctor can read it before{' '}
            {row.video ? 'the call' : 'you go in'}.
          </p>
        )}
        {row.video && ['booked', 'form_sent', 'with_doctor'].includes(row.status) && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            {row.can_join
              ? 'The video visit is open. You can join now.'
              : 'You do not need to come to the clinic. The Join button shows here 15 minutes before the start.'}
          </p>
        )}
        {row.status === 'form_sent' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            The clinic has your form.{row.token ? ` Your token is ${row.token}.` : ''}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {row.can_join && (
          <RollButton type="button" className={MAIN_BUTTON} onClick={() => onVideo(row)}>
            Join the video visit
          </RollButton>
        )}
        {row.can_send_form && (
          <RollButton type="button" className={row.can_join ? BUTTON : MAIN_BUTTON} onClick={() => onSendForm(row.reason)}>
            Fill in the form
          </RollButton>
        )}
        {row.can_cancel && !asking && (
          <RollButton type="button" className={BUTTON} onClick={() => setAsking(true)}>
            Cancel
          </RollButton>
        )}
        {row.can_cancel && asking && (
          <>
            <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
              Keep it
            </RollButton>
            <RollButton
              type="button"
              className={`${BUTTON} text-danger`}
              disabled={busy}
              onClick={() => onCancel(row)}
            >
              Yes, cancel
            </RollButton>
          </>
        )}
      </div>
    </article>
  );
}

export function AppointmentsPanel({ consentGranted, onSendForm, onChanged, onVideo }) {
  const { showToast } = useToast();
  const [mine, setMine] = useState([]);
  const [doctors, setDoctors] = useState(null);
  const [failed, setFailed] = useState(false);
  // What was chosen on the doctor's page, before signing in.
  const [doctorId, setDoctorId] = useState(() => pickedTime.get()?.doctor_id || null);
  const [startsAt, setStartsAt] = useState(() => pickedTime.get()?.starts_at || null);
  const [department, setDepartment] = useState(null);
  const [day, setDay] = useState(null);
  const [byVideo, setByVideo] = useState(false);
  const [reason, setReason] = useState('');
  const [urgent, setUrgent] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [rows, list] = await Promise.all([api.myAppointments(), api.listDoctors()]);
      setMine(rows);
      setDoctors(list);
      setFailed(false);
      onChanged(rows);
    } catch {
      setFailed(true);
    }
  }, [onChanged]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS); // the doctor may accept or reject
    return () => clearInterval(timer);
  }, [load]);

  const doctor = doctors?.find((d) => d.doctor_id === doctorId);
  const openDays = doctor?.days.filter((d) => d.times.length > 0) || [];
  const chosenDay =
    openDays.find((d) => d.day === day) ||
    openDays.find((d) => d.times.some((t) => t.starts_at === startsAt)) ||
    openDays[0];
  const chosenTime = chosenDay?.times.find((t) => t.starts_at === startsAt);

  // Doctors who have not chosen a department yet are under "Other doctors".
  const groupOf = (d) => (DEPARTMENTS.some((x) => x.key === d.department) ? d.department : 'other');
  const groups = [...DEPARTMENTS, { key: 'other', name: 'Other doctors' }].filter((group) =>
    doctors?.some((d) => groupOf(d) === group.key),
  );
  const shownGroup = department || (doctor && groupOf(doctor));
  const choose = (id) => {
    pickedTime.clear();
    setDoctorId(id);
    setDay(null);
    setStartsAt(null);
    setByVideo(false);
  };

  const video = Boolean(doctor?.video && byVideo);

  const today = new Date();
  const live = (row) => !['cancelled', 'past', 'done', 'no_show', 'expired'].includes(row.status) || row.can_send_form;
  const upcoming = mine.filter(live);
  const earlier = mine
    .filter((row) => !live(row))
    .reverse()
    .filter((row) => today - new Date(row.starts_at) < 90 * 24 * 3600 * 1000);

  const book = async (e) => {
    e.preventDefault();
    if (busy || !chosenTime) return;
    setBusy(true);
    setUrgent(null);
    try {
      const reply = await api.bookAppointment({
        doctor_id: doctorId,
        starts_at: chosenTime.starts_at,
        reason: reason.trim(),
        video,
      });
      if (reply.booked) {
        const when = `${dayLabel(chosenDay.day)}, ${timeLabel(chosenTime.time)}`;
        showToast(
          reply.appointment.status === 'requested'
            ? `Request sent for ${when}. The doctor will answer.`
            : `Booked for ${when}.`,
        );
        pickedTime.clear();
        setDoctorId(null);
        setByVideo(false);
        setReason('');
      } else {
        setUrgent(reply);
      }
    } catch (err) {
      showToast(err.message || 'Could not book this time.', 'danger');
    }
    setStartsAt(null);
    await load(); // also after a failure: someone else may have taken the time
    setBusy(false);
  };

  const cancel = async (row) => {
    setBusy(true);
    try {
      await api.cancelAppointment(row.id);
      showToast('Appointment cancelled.');
    } catch (err) {
      showToast(err.message || 'Could not cancel.', 'danger');
    }
    await load();
    setBusy(false);
  };

  const rows = (list) =>
    list.map((row) => (
      <AppointmentRow key={row.id} row={row} busy={busy} onCancel={cancel} onSendForm={onSendForm} onVideo={onVideo} />
    ));

  return (
    <div className="flex flex-col gap-5">
      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          Appointments could not be loaded. Please try again.
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Your appointments</h2>
        </div>
        {upcoming.length ? (
          rows(upcoming)
        ) : (
          <EmptyState
            loaded={Boolean(doctors)}
            failed={failed}
            icon="calendar"
            title="You have no upcoming appointments"
            text="Choose a department below to see who is free."
          />
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Book an appointment</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            For an emergency, do not book. Call 112 or go to the nearest emergency department.
          </p>
        </div>
        {!api.isLive() && (
          <p className="border-b border-line bg-warn-soft px-6 py-3 text-[13px] text-warn">
            Demo mode. A booking is saved only in this browser, so a clinician who is signed in
            with a real account or in another window will not see it.
          </p>
        )}
        {!consentGranted ? (
          <p className="px-6 py-6 text-[13px] text-warn">
            To book, first give your consent under Privacy &amp; consent.
          </p>
        ) : doctors?.length === 0 ? (
          <p className="px-6 py-6 text-[13px] text-ink-secondary">No doctor is taking bookings yet.</p>
        ) : (
          <form onSubmit={book} className="flex flex-col gap-5 p-6">
            <div className="flex flex-col gap-2">
              <span className="text-[12.5px] font-medium text-ink">Department</span>
              <div className="flex flex-wrap gap-2">
                {groups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    aria-pressed={group.key === shownGroup}
                    onClick={() => {
                      setDepartment(group.key);
                      if (!doctor || groupOf(doctor) !== group.key) choose(null);
                    }}
                    className={`cursor-pointer rounded-lg border px-3 py-2 text-[13px] font-medium transition ${chosen(group.key === shownGroup)}`}
                  >
                    {group.name}
                  </button>
                ))}
              </div>
            </div>

            {shownGroup && (
              <div className="flex flex-col gap-2">
                <span className="text-[12.5px] font-medium text-ink">Doctor</span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {doctors.filter((d) => groupOf(d) === shownGroup).map((d) => {
                    const next = nextDay(d);
                    const languages = languageList(d.languages).join(', ');
                    return (
                      <button
                        key={d.doctor_id}
                        type="button"
                        aria-pressed={d.doctor_id === doctorId}
                        disabled={!next}
                        onClick={() => choose(d.doctor_id)}
                        className={`cursor-pointer rounded-lg border px-4 py-3 text-left transition disabled:cursor-default disabled:opacity-60 ${chosen(d.doctor_id === doctorId)}`}
                      >
                        <span className="flex items-center gap-3">
                          <DoctorPhoto doctor={d} className="h-12 w-12" />
                          <span className="min-w-0 break-words">
                            <span className="block text-[14px] font-medium text-ink">{d.name}</span>
                            <span className="block text-[12.5px]">
                              {[d.speciality, d.qualification].filter(Boolean).join(' · ')}
                            </span>
                            {languages && <span className="block text-[12px]">Speaks {languages}</span>}
                          </span>
                        </span>
                        <span className="mt-1 block text-[12px]">
                          {next
                            ? `Next free: ${dayLabel(next.day)}, ${timeLabel(next.times[0].time)}`
                            : 'No free times in the next 14 days'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {chosenDay && (
              <>
                <div className="flex flex-col gap-2">
                  <span className="text-[12.5px] font-medium text-ink">Day</span>
                  <div className="flex flex-wrap gap-2">
                    {openDays.map((d) => (
                      <button
                        key={d.day}
                        type="button"
                        aria-pressed={d.day === chosenDay.day}
                        onClick={() => {
                          setDay(d.day);
                          setStartsAt(null);
                        }}
                        className={`cursor-pointer rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition ${chosen(d.day === chosenDay.day)}`}
                      >
                        {dayLabel(d.day)}
                        <span className="block text-[11.5px] font-normal">{d.times.length} free</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-[12.5px] font-medium text-ink">Time</span>
                  <div className="flex flex-wrap gap-2">
                    {chosenDay.times.map((t) => (
                      <button
                        key={t.starts_at}
                        type="button"
                        aria-pressed={t.starts_at === startsAt}
                        onClick={() => setStartsAt(t.starts_at)}
                        className={`w-24 cursor-pointer rounded-lg border py-2 text-[13px] font-medium tabular-nums transition ${chosen(t.starts_at === startsAt)}`}
                      >
                        {timeLabel(t.time)}
                      </button>
                    ))}
                  </div>
                </div>
                {doctor.video && (
                  <div className="flex flex-col gap-2">
                    <span className="text-[12.5px] font-medium text-ink">At the clinic or by video?</span>
                    <VisitKind video={byVideo} onPick={setByVideo} />
                    {video && (
                      <span className="text-[12px] text-ink-muted">
                        You see the doctor on this website. You need a camera, a microphone and a quiet place.
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="appointment_reason" className="text-[12.5px] font-medium text-ink">
                    What is the visit for?
                  </label>
                  <input
                    id="appointment_reason"
                    required
                    minLength={3}
                    maxLength={300}
                    value={reason}
                    onChange={(e) => {
                      setReason(e.target.value);
                      setUrgent(null);
                    }}
                    placeholder="e.g. itchy skin on both arms for a week"
                    className="h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                  />
                  <span className="text-[12px] text-ink-muted">
                    We check this for urgent warning signs before booking. Use made-up details only.
                  </span>
                </div>
                {urgent && (
                  <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-[13px] text-danger">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <strong className="font-semibold">Do not wait for an appointment. Nothing was booked.</strong>
                      <p className="mt-1 leading-relaxed">{urgent.message}</p>
                      <RollButton type="button" className={`${BUTTON} mt-3`} onClick={() => onSendForm(reason.trim())}>
                        Tell the clinic now
                      </RollButton>
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <RollButton
                    type="submit"
                    className={MAIN_BUTTON}
                    disabled={busy || !chosenTime || reason.trim().length < 3}
                  >
                    {chosenTime
                      ? `Book ${dayLabel(chosenDay.day)}, ${timeLabel(chosenTime.time)}${video ? ', by video' : ''}`
                      : 'Choose a time'}
                  </RollButton>
                  <span className="flex items-center gap-1.5 text-[12px] text-ink-muted">
                    <Check className="h-3.5 w-3.5" />
                    You can cancel until it starts. If you feel worse before then, do not wait.
                  </span>
                </div>
              </>
            )}
          </form>
        )}
      </section>

      {earlier.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Earlier and cancelled
          </h2>
          {rows(earlier)}
        </section>
      )}
    </div>
  );
}
