import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { AddStaff } from './AddStaff.jsx';
import { DoctorPhoto } from './DoctorCard.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

function PersonRow({ person, busy, onInvite, onRemove }) {
  const [asking, setAsking] = useState(false);
  const invited = person.status === 'invited';
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <DoctorPhoto doctor={person} className="h-13 w-13" />
      <div className="min-w-[200px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words text-[16px] font-medium text-ink">{person.name}</h3>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${
              invited
                ? 'border-warn-line bg-warn-soft text-warn'
                : 'border-success-line bg-success-soft text-success'
            }`}
          >
            {invited ? 'Invited' : 'Can sign in'}
          </span>
        </div>
        <p className="mt-0.5 break-words text-[15px] text-ink-secondary">{person.email}</p>
        {invited && (
          <p className="mt-1 text-[14px] text-ink-muted">Has not opened the link in the email yet.</p>
        )}
      </div>
      {asking ? (
        <div role="alert" className="flex w-full flex-wrap items-center gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5">
          <p className="min-w-[220px] flex-1 text-[15px] text-danger">
            {person.name} is signed out at once and can no longer book for patients. Bookings that
            were already made stay.
          </p>
          <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
            Keep
          </RollButton>
          <RollButton type="button" className={`${BUTTON} text-danger`} disabled={busy} onClick={() => onRemove(person)}>
            Yes, remove
          </RollButton>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {invited && (
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => onInvite(person)}>
              Send the email again
            </RollButton>
          )}
          <RollButton
            type="button"
            className={BUTTON}
            disabled={busy}
            aria-label={`Remove ${person.name}`}
            onClick={() => setAsking(true)}
          >
            Remove
          </RollButton>
        </div>
      )}
    </article>
  );
}

export function AdminReception() {
  const { showToast } = useToast();
  const [people, setPeople] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setPeople(await api.adminReception());
      setProblem('');
    } catch (err) {
      setProblem(err.message || 'The reception staff could not be loaded.');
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
  const invite = (person) =>
    run(async () => {
      const { email_sent: sent } = await api.inviteReceptionist(person.id);
      if (!sent) throw new Error('The email could not be sent. Please try again later.');
      showToast(`Invitation sent to ${person.email}.`);
    });
  const remove = (person) =>
    run(async () => {
      await api.removeReceptionist(person.id);
      showToast(`${person.name} no longer works at reception.`);
    });

  return (
    <>
      <AddStaff
        title="Add reception staff"
        about="Check the spelling: whoever reads this email can see the names and phone numbers of patients."
        example="Rina Bose"
        button="Add to reception"
        role="reception staff"
        warning="At reception, this person can book for patients and see their names and phone numbers, and no longer sees the patient pages."
        add={api.addReceptionist}
        onAdded={load}
      />
      {problem && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          {problem}
        </p>
      )}
      <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
        <h2 className="border-b border-line px-5 py-4.5 md:px-6 text-[17px] font-semibold tracking-[-0.02em] text-ink">
          Reception staff{people ? ` (${people.length})` : ''}
        </h2>
        {!people?.length && (
          <EmptyState
            loaded={Boolean(people)}
            failed={Boolean(problem)}
            icon="bell"
            title="Nobody works at reception yet"
            text="Add the first person above. They get an email with a link to sign in."
          />
        )}
        {people?.map((person) => (
          <PersonRow key={person.id} person={person} busy={busy} onInvite={invite} onRemove={remove} />
        ))}
      </section>
    </>
  );
}
