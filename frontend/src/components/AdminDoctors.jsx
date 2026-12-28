import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { findDepartment } from '../lib/departments.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';
const EMPTY = { full_name: '', email: '' };
const MAIL_FAILED = 'The email could not be sent. Use "Send the email again" in the list.';

const STATUS = {
  taking: ['Taking bookings', 'border-success-line bg-success-soft text-success', ''],
  not_taking: ['Not taking bookings', 'border-line bg-subtle text-ink-secondary', 'The doctor turned bookings off under Appointments.'],
  no_hours: ['No hours yet', 'border-warn-line bg-warn-soft text-warn', 'Patients see this doctor after the doctor signs in and saves their hours under Appointments.'],
  invited: ['Invited', 'border-warn-line bg-warn-soft text-warn', 'Has not opened the link in the email yet.'],
};

function AddDoctor({ onAdded }) {
  const { showToast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [found, setFound] = useState(null); // an account that exists: ask before changing it
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => {
    setForm({ ...form, [field]: e.target.value });
    setFound(null);
    setProblem('');
  };

  const send = async (confirmed) => {
    if (saving) return;
    setSaving(true);
    setProblem('');
    try {
      const reply = await api.addDoctor({
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        confirmed,
      });
      if (reply.result === 'confirm') {
        setFound(reply);
      } else {
        setFound(null);
        setForm(EMPTY);
        if (reply.email_sent === false) setProblem(MAIL_FAILED);
        else {
          showToast(
            reply.result === 'invited'
              ? `Invitation sent to ${reply.email}.`
              : `${reply.name} is now a doctor and must sign in again.`,
          );
        }
        onAdded();
      }
    } catch (err) {
      setFound(null);
      setProblem(err.message || 'Could not add this doctor.');
    }
    setSaving(false);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Add a doctor</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          A new person gets an email with a link to choose a password. Check the spelling: whoever
          reads this email can open patient records.
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(false);
        }}
        className="flex flex-col gap-4 p-6"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="doctor-name" className="text-[12.5px] font-medium text-ink">Full name</label>
            <input
              id="doctor-name"
              required
              minLength={2}
              maxLength={80}
              placeholder="e.g. Dr A Sen"
              value={form.full_name}
              onChange={set('full_name')}
              className={FIELD}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="doctor-email" className="text-[12.5px] font-medium text-ink">Email</label>
            <input
              id="doctor-email"
              type="email"
              required
              maxLength={100}
              placeholder="e.g. sen@example.com"
              value={form.email}
              onChange={set('email')}
              className={FIELD}
            />
          </div>
        </div>
        {problem && (
          <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] text-danger">
            {problem}
          </p>
        )}
        {found ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
            <p>
              {found.email} already has an account in the name of <strong>{found.name}</strong>. As a
              doctor, this person can open patient records, and no longer sees the patient pages.
            </p>
            <div className="flex flex-wrap gap-2">
              <RollButton type="button" className={BUTTON} onClick={() => setFound(null)}>
                Go back
              </RollButton>
              <RollButton type="button" className={BUTTON} disabled={saving} onClick={() => send(true)}>
                Yes, make them a doctor
              </RollButton>
            </div>
          </div>
        ) : (
          <div>
            <RollButton type="submit" className={MAIN_BUTTON} disabled={saving}>
              {saving ? 'Adding…' : 'Add doctor'}
            </RollButton>
          </div>
        )}
      </form>
    </section>
  );
}

function DoctorRow({ doctor, busy, onInvite, onRemove }) {
  const [asking, setAsking] = useState(false);
  const [label, tone, hint] = STATUS[doctor.status];
  const about = [findDepartment(doctor.department)?.name, doctor.speciality, doctor.email];
  const visits = `${doctor.coming_up} coming ${doctor.coming_up === 1 ? 'appointment' : 'appointments'}`;
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words text-[14px] font-medium text-ink">{doctor.name}</h3>
          <span className={`rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium ${tone}`}>{label}</span>
        </div>
        <p className="mt-0.5 break-words text-[13px] text-ink-secondary">
          {about.filter(Boolean).join(' · ')}
          {doctor.coming_up > 0 && ` · ${visits}`}
        </p>
        {hint && <p className="mt-1 text-[12.5px] text-ink-muted">{hint}</p>}
      </div>
      {!asking && (
        <div className="flex flex-wrap gap-2">
          {doctor.status === 'invited' && (
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onInvite(doctor)}>
              Send the email again
            </RollButton>
          )}
          <RollButton
            type="button"
            className={BUTTON}
            disabled={busy}
            aria-label={`Remove ${doctor.name}`}
            onClick={() => setAsking(true)}
          >
            Remove
          </RollButton>
        </div>
      )}
      {asking && (
        <div role="alert" className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3">
          <p className="min-w-[220px] flex-1 text-[13px] text-danger">
            {doctor.name} is signed out at once and can no longer open patient records.
            {doctor.coming_up > 0 && ` ${visits} will be cancelled, and the patients will see why.`} Signed
            prescriptions stay.
          </p>
          <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
            Keep
          </RollButton>
          <RollButton type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={() => onRemove(doctor)}>
            Yes, remove
          </RollButton>
        </div>
      )}
    </article>
  );
}

export function AdminDoctors() {
  const { showToast } = useToast();
  const [doctors, setDoctors] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDoctors(await api.adminDoctors());
      setProblem('');
    } catch (err) {
      setProblem(err.message || 'The doctors could not be loaded.');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (work) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    await load();
    setBusy(false);
  };
  const invite = (doctor) =>
    run(async () => {
      const { email_sent: sent } = await api.inviteDoctor(doctor.id);
      if (!sent) throw new Error('The email could not be sent. Please try again later.');
      showToast(`Invitation sent to ${doctor.email}.`);
    });
  const remove = (doctor) =>
    run(async () => {
      const { cancelled } = await api.removeDoctor(doctor.id);
      showToast(
        `${doctor.name} is no longer a doctor.${cancelled ? ` Cancelled appointments: ${cancelled}.` : ''}`,
      );
    });

  return (
    <>
      <AddDoctor onAdded={load} />
      {problem && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          {problem}
        </p>
      )}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
          Doctors{doctors ? ` (${doctors.length})` : ''}
        </h2>
        {!doctors?.length && (
          <p className="px-6 py-8 text-center text-[13px] text-ink-secondary">
            {doctors ? 'No doctors yet.' : problem ? 'Not available.' : 'Loading…'}
          </p>
        )}
        {doctors?.map((doctor) => (
          <DoctorRow key={doctor.id} doctor={doctor} busy={busy} onInvite={invite} onRemove={remove} />
        ))}
      </section>
    </>
  );
}
