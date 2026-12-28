import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { findDepartment } from '../lib/departments.js';
import { useToast } from '../context/ToastContext.jsx';
import { AddStaff } from './AddStaff.jsx';
import { DoctorPhoto } from './DoctorCard.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

const STATUS = {
  taking: ['Taking bookings', 'border-success-line bg-success-soft text-success', ''],
  not_taking: ['Not taking bookings', 'border-line bg-subtle text-ink-secondary', 'The doctor turned bookings off under Appointments.'],
  no_hours: ['No hours yet', 'border-warn-line bg-warn-soft text-warn', 'Patients see this doctor after the doctor signs in and saves their hours under Appointments.'],
  invited: ['Invited', 'border-warn-line bg-warn-soft text-warn', 'Has not opened the link in the email yet.'],
};

function DoctorRow({ doctor, busy, onInvite, onRemove }) {
  const [asking, setAsking] = useState(false);
  const [label, tone, hint] = STATUS[doctor.status];
  const about = [findDepartment(doctor.department)?.name, doctor.speciality, doctor.email];
  const visits = `${doctor.coming_up} coming ${doctor.coming_up === 1 ? 'appointment' : 'appointments'}`;
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <DoctorPhoto doctor={doctor} className="h-13 w-13" />
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words text-[16px] font-semibold text-ink">{doctor.name}</h3>
          <span className={`rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${tone}`}>{label}</span>
        </div>
        <p className="mt-0.5 break-words text-[15px] text-ink-secondary">
          {about.filter(Boolean).join(' · ')}
          {doctor.coming_up > 0 && ` · ${visits}`}
        </p>
        {hint && <p className="mt-1 text-[14px] text-ink-muted">{hint}</p>}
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
        <div role="alert" className="flex w-full flex-wrap items-center gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5">
          <p className="min-w-[220px] flex-1 text-[15px] text-danger">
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
      <AddStaff
        title="Add a doctor"
        about="Check the spelling: whoever reads this email can open patient records."
        example="Dr A Sen"
        button="Add doctor"
        role="a doctor"
        warning="As a doctor, this person can open patient records, and no longer sees the patient pages."
        add={api.addDoctor}
        onAdded={load}
      />
      {problem && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          {problem}
        </p>
      )}
      <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
        <h2 className="border-b border-line px-5 py-4.5 md:px-6 text-[17px] font-semibold tracking-[-0.02em] text-ink">
          Doctors{doctors ? ` (${doctors.length})` : ''}
        </h2>
        {!doctors?.length && (
          <EmptyState
            loaded={Boolean(doctors)}
            failed={Boolean(problem)}
            icon="general"
            title="No doctors yet"
            text="Add the first one above. They get an email with a link to sign in."
          />
        )}
        {doctors?.map((doctor) => (
          <DoctorRow key={doctor.id} doctor={doctor} busy={busy} onInvite={invite} onRemove={remove} />
        ))}
      </section>
    </>
  );
}
