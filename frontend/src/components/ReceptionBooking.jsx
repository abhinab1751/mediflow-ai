import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Search } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { DEPARTMENTS, languageList, nextDay } from '../lib/departments.js';
import { useToast } from '../context/ToastContext.jsx';
import { DoctorPhoto } from './DoctorCard.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';
import { TimePicker, findTime } from './TimePicker.jsx';
import { VisitKind } from './VisitKind.jsx';

const FIELD =
  'h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
const LABEL = 'text-[14px] font-medium text-ink';
const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';
const VIA = [
  ['walk_in', 'At the desk'],
  ['phone', 'On the phone'],
];
const MOST_FOUND = 10; // the server sends no more than this

function Section({ title, about, children }) {
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
      <div className="border-b border-line px-5 py-4.5 md:px-6">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
        {about && <p className="mt-0.5 text-[14px] text-ink-muted">{about}</p>}
      </div>
      <div className="flex flex-col gap-5 p-5 md:p-6">{children}</div>
    </section>
  );
}

function Problem({ text }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] text-danger">
      {text}
    </p>
  );
}

function NewPatient({ typed, onAdded, onBack }) {
  const isPhone = !/[^\d ()+-]/.test(typed);
  const [name, setName] = useState(isPhone ? '' : typed);
  const [phone, setPhone] = useState(isPhone ? typed : '');
  const [agreed, setAgreed] = useState(false);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem('');
    try {
      onAdded(await api.addDeskPatient({ full_name: name.trim(), phone: phone.trim(), consent: true }));
    } catch (err) {
      setProblem(err.message || 'Could not add this patient.');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-xl border border-line bg-canvas p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="desk-name" className={LABEL}>Full name</label>
          <input id="desk-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={FIELD} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="desk-phone" className={LABEL}>Phone number</label>
          <input id="desk-phone" type="tel" required maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} className={FIELD} />
          <span className="text-[13.5px] text-ink-muted">We call this number if the doctor cancels. A family can share one.</span>
        </div>
      </div>
      <div className="rounded-xl border border-line bg-subtle px-4 py-3 text-[15px] text-ink">
        <p className="font-medium">Read this to the patient:</p>
        <p className="mt-1 leading-relaxed text-ink-secondary">
          “The clinic saves your name, your phone number, what the visit is for, and what the doctor
          writes down, such as your allergies and your prescription. The clinic&apos;s doctors see
          this. Reception sees only your name, number and times. You can ask us to stop at any time.
          Do you agree?”
        </p>
        <label className="mt-3 flex cursor-pointer items-center gap-2.5 font-medium">
          <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="h-4 w-4" />
          The patient said yes
        </label>
      </div>
      <Problem text={problem} />
      <div className="flex flex-wrap gap-2">
        <RollButton type="button" className={BUTTON} onClick={onBack}>Go back</RollButton>
        <RollButton type="submit" className={MAIN_BUTTON} disabled={saving || !agreed}>
          {saving ? 'Saving…' : 'Save patient'}
        </RollButton>
      </div>
    </form>
  );
}

/** Finds a patient, or adds a new one. */
function FindPatient({ onChoose }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState('');

  const find = async (e) => {
    e.preventDefault();
    setProblem('');
    setAdding(false);
    try {
      setFound(await api.findPatients(text.trim()));
    } catch (err) {
      setFound(null);
      setProblem(err.message || 'Could not search.');
    }
  };

  return (
    <>
      <form onSubmit={find} className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
          <label htmlFor="desk-search" className={LABEL}>Name or phone number</label>
          <input
            id="desk-search"
            required
            maxLength={80}
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setFound(null);
            }}
            className={FIELD}
          />
        </div>
        <RollButton type="submit" className={`${MAIN_BUTTON} inline-flex min-h-12 items-center gap-2`}>
          <Search className="h-3.5 w-3.5" />
          Find
        </RollButton>
      </form>
      <Problem text={problem} />
      {found && !adding && (
        <>
          <div className="overflow-hidden rounded-xl border border-line empty:hidden">
            {found.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => onChoose(person)}
                className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3 text-left transition last:border-b-0 hover:bg-hover"
              >
                <span className="text-[16px] font-medium text-ink">{person.name}</span>
                <span className="text-[15px] tabular-nums text-ink-secondary">{person.phone || 'No phone number'}</span>
                {person.has_account && <span className="text-[14px] text-ink-muted">Has an account</span>}
                <span className="ml-auto text-[15px] font-medium text-ink underline">Choose</span>
              </button>
            ))}
          </div>
          {found.length === MOST_FOUND && (
            <p className="text-[14px] text-ink-muted">Only the first {MOST_FOUND} are shown. Type more of the name.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[15px] text-ink-secondary">
              {found.length ? 'Not in this list?' : 'Nobody was found.'}
            </span>
            <RollButton type="button" className={BUTTON} onClick={() => setAdding(true)}>
              Add a new patient
            </RollButton>
          </div>
        </>
      )}
      {adding && <NewPatient typed={text.trim()} onAdded={onChoose} onBack={() => setAdding(false)} />}
    </>
  );
}

function ChosenPatient({ patient, onChange, onCancelled }) {
  const { showToast } = useToast();
  const [asking, setAsking] = useState(null); // 'withdraw', or the id of an appointment
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    setAsking(null);
    setBusy(false);
  };
  const cancel = (row) =>
    run(async () => {
      await api.cancelForPatient(row.id);
      showToast('Appointment cancelled.');
      onCancelled(row.id);
    });
  const withdraw = () =>
    run(async () => {
      const { cancelled } = await api.withdrawDeskPatient(patient.id);
      showToast(`Consent ended.${cancelled ? ` Cancelled appointments: ${cancelled}.` : ''}`);
      onChange();
    });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-[17px] font-semibold text-ink">{patient.name}</span>
        <span className="text-[15px] tabular-nums text-ink-secondary">{patient.phone || 'No phone number'}</span>
        <span className="text-[14px] text-ink-muted">
          {patient.has_account ? 'Has an account and sees the booking there' : 'No account'}
        </span>
        <RollButton type="button" className={`${BUTTON} ml-auto`} onClick={onChange}>
          Another patient
        </RollButton>
      </div>
      {patient.coming_up.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-canvas px-4 py-2.5 text-[15px] text-ink">
          <span>
            Already booked: {dayLabel(row.day)}, {timeLabel(row.time)} with {row.doctor}
            {row.video && ', by video'}
          </span>
          <div className="ml-auto flex gap-2">
            {asking === row.id ? (
              <>
                <RollButton type="button" className={BUTTON} onClick={() => setAsking(null)}>Keep it</RollButton>
                <RollButton type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={() => cancel(row)}>
                  Yes, cancel
                </RollButton>
              </>
            ) : (
              <RollButton type="button" className={BUTTON} onClick={() => setAsking(row.id)}>Cancel</RollButton>
            )}
          </div>
        </div>
      ))}
      {!patient.has_account &&
        (asking === 'withdraw' ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5">
            <p className="min-w-[220px] flex-1 text-[15px] text-danger">
              Doctors and reception no longer see this patient, and all coming appointments are cancelled.
            </p>
            <RollButton type="button" className={BUTTON} onClick={() => setAsking(null)}>Go back</RollButton>
            <RollButton type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={withdraw}>
              Yes, end the consent
            </RollButton>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAsking('withdraw')}
            className="cursor-pointer self-start text-[14px] text-ink-secondary underline underline-offset-[3px] transition hover:text-ink"
          >
            The patient no longer agrees
          </button>
        ))}
    </div>
  );
}

/** Reception books for someone at the desk or on the phone. followUp: a visit that a doctor asked
    for, as on the list of calls. Then the patient and the doctor are already chosen. */
export function ReceptionBooking({ followUp = null }) {
  const { showToast } = useToast();
  const [via, setVia] = useState(followUp ? 'phone' : 'walk_in');
  const [patient, setPatient] = useState(null);
  const [doctors, setDoctors] = useState(null);
  const [failed, setFailed] = useState(false);
  const [department, setDepartment] = useState('');
  const [doctorId, setDoctorId] = useState(followUp?.doctor_id || null);
  const [startsAt, setStartsAt] = useState(null);
  const [byVideo, setByVideo] = useState(false);
  const [reason, setReason] = useState(followUp ? 'Follow-up visit' : '');
  const [urgent, setUrgent] = useState(null);
  const [booked, setBooked] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDoctors(await api.receptionDoctors());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!followUp) return;
    // If this fails, reception can still search by hand.
    api.findPatients(followUp.patient)
      .then((found) => setPatient((now) => now || found.find((p) => p.id === followUp.patient_id) || null))
      .catch(() => {});
  }, [followUp]);

  const soonest = (d) => nextDay(d)?.times[0].starts_at || '9999';
  const shown = (doctors || [])
    .filter((d) => !department || d.department === department)
    .sort((a, b) => soonest(a).localeCompare(soonest(b)));
  const doctor = shown.find((d) => d.doctor_id === doctorId);
  const time = findTime(doctor?.days, startsAt);
  // The patient joins from their own account.
  const canVideo = Boolean(doctor?.video && patient?.has_account);

  const choosePatient = (person) => {
    setPatient(person);
    setBooked(null);
    setUrgent(null);
    load(); // the free times may be old when the desk was quiet
  };
  const chooseDoctor = (id) => {
    setDoctorId(id);
    setStartsAt(null);
    setByVideo(false);
  };

  const book = async (e) => {
    e.preventDefault();
    if (busy || !time) return;
    setBusy(true);
    setUrgent(null);
    try {
      const reply = await api.bookForPatient({
        patient_id: patient.id,
        doctor_id: doctorId,
        starts_at: time.starts_at,
        reason: reason.trim(),
        via,
        video: canVideo && byVideo,
      });
      if (reply.booked) {
        setBooked({ ...reply.appointment, patient });
        setPatient(null);
        setDoctorId(null);
        setByVideo(false);
        setReason('');
        window.scrollTo(0, 0);
      } else {
        setUrgent(reply);
      }
    } catch (err) {
      showToast(err.message || 'Could not book this time.', 'danger');
    }
    await load(); // also after a failure: someone else may have taken the time
    setBusy(false);
  };

  return (
    <>
      {booked && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-success-line bg-success-soft px-5 py-4.5 md:px-6 text-success">
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="text-[15.5px]">
            <strong className="font-semibold">
              Booked: {booked.patient.name}, {dayLabel(booked.day)}, {timeLabel(booked.time)} with {booked.doctor}
              {booked.video && ', by video'}.
            </strong>
            <p className="mt-0.5">
              Tell the patient the day, the time and the doctor.
              {booked.video && ' They join from their MediFlow account, up to 15 minutes before the start.'}
              {!booked.patient.has_account && ' No message is sent, because this patient has no account.'}
            </p>
          </div>
        </div>
      )}

      <Section title="1. The patient" about="In an emergency, do not book. Call a doctor to the desk, or 112. Use made-up people only.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Where is the patient?">
          {VIA.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={via === key}
              onClick={() => setVia(key)}
              className={`min-h-10.5 cursor-pointer rounded-full border px-4.5 text-[14.5px] font-semibold transition ${chosen(via === key)}`}
            >
              {label}
            </button>
          ))}
        </div>
        {patient ? (
          <ChosenPatient
            key={patient.id}
            patient={patient}
            onChange={() => {
              setPatient(null);
              setUrgent(null);
            }}
            onCancelled={(id) => {
              setPatient({ ...patient, coming_up: patient.coming_up.filter((row) => row.id !== id) });
              load();
            }}
          />
        ) : (
          <FindPatient onChoose={choosePatient} />
        )}
      </Section>

      {followUp && patient && (
        <p className="rounded-[20px] border border-line bg-subtle px-5 py-3.5 text-[15px] text-ink">
          {followUp.doctor} wants to see {followUp.patient} again around <strong className="font-semibold">{dayLabel(followUp.day)}</strong>.
        </p>
      )}

      {patient && (
        <Section title="2. The doctor and the time" about="The doctor who is free soonest comes first.">
          {failed && <Problem text="The doctors could not be loaded. Please try again." />}
          {!doctors ? (
            <EmptyState loaded={false} failed={failed} />
          ) : (
            <>
              <select
                aria-label="Department"
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  chooseDoctor(null);
                }}
                className={`${FIELD} sm:w-64`}
              >
                <option value="">All departments</option>
                {DEPARTMENTS.filter((x) => doctors.some((d) => d.department === x.key)).map((x) => (
                  <option key={x.key} value={x.key}>{x.name}</option>
                ))}
              </select>
              {!shown.length && <p className="text-[15px] text-ink-secondary">No doctor has saved working hours yet.</p>}
              <div className="grid max-h-[400px] grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2">
                {shown.map((d) => {
                  const next = nextDay(d);
                  return (
                    <button
                      key={d.doctor_id}
                      type="button"
                      aria-pressed={d.doctor_id === doctorId}
                      disabled={!next}
                      onClick={() => chooseDoctor(d.doctor_id)}
                      className={`cursor-pointer rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-default disabled:opacity-60 ${chosen(d.doctor_id === doctorId)}`}
                    >
                      <span className="flex items-center gap-3">
                        <DoctorPhoto doctor={d} className="h-12 w-12" />
                        <span className="min-w-0 break-words">
                          <span className="block text-[16px] font-semibold text-ink">{d.name}</span>
                          <span className="block text-[14px]">
                            {[d.speciality, languageList(d.languages).join(', ')].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </span>
                      <span className="mt-2 block text-[14px]">
                        {next
                          ? `Next free: ${dayLabel(next.day)}, ${timeLabel(next.times[0].time)}`
                          : 'No free times in the next 14 days'}
                      </span>
                    </button>
                  );
                })}
              </div>
              {doctor && (
                <div>
                  <TimePicker key={doctorId} days={doctor.days} startsAt={startsAt} onPick={setStartsAt} />
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {patient && doctor && (
        <Section title="3. The visit">
          <form onSubmit={book} className="flex flex-col gap-4">
            {canVideo && <VisitKind video={byVideo} onPick={setByVideo} />}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="desk-reason" className={LABEL}>What is the visit for?</label>
              <input
                id="desk-reason"
                required
                minLength={3}
                maxLength={300}
                autoComplete="off"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setUrgent(null);
                }}
                placeholder="In the patient's own words, e.g. itchy skin for a week"
                className={FIELD}
              />
              <span className="text-[13.5px] text-ink-muted">
                Only the doctor sees this after you book. It is checked for urgent warning signs first.
              </span>
            </div>
            {urgent && (
              <div role="alert" className="flex items-start gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5.5 text-[15px] text-danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <strong className="font-semibold">
                    This may be urgent. Nothing was booked.{' '}
                    {via === 'walk_in' ? 'Call a doctor to the desk now.' : 'Read this to the caller now:'}
                  </strong>
                  <p className="mt-1 leading-relaxed">{urgent.message}</p>
                </div>
              </div>
            )}
            <div>
              <RollButton type="submit" className={MAIN_BUTTON} disabled={busy || !time || reason.trim().length < 3}>
                {time
                  ? `Book ${dayLabel(time.day)}, ${timeLabel(time.time)}${canVideo && byVideo ? ', by video' : ''}`
                  : 'Choose a time first'}
              </RollButton>
            </div>
          </form>
        </Section>
      )}
    </>
  );
}
