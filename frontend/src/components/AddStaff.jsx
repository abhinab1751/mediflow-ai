import React, { useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
const EMPTY = { full_name: '', email: '' };
const MAIL_FAILED = 'The email could not be sent. Use "Send the email again" in the list.';

/** The form with which an admin adds a doctor or a receptionist. role: "a doctor". */
export function AddStaff({ title, about, example, button, role, warning, add, onAdded }) {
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
      const reply = await add({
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
              : `${reply.name} is now ${role} and must sign in again.`,
          );
        }
        onAdded();
      }
    } catch (err) {
      setFound(null);
      setProblem(err.message || 'Could not add this person.');
    }
    setSaving(false);
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
      <div className="border-b border-line px-5 py-4.5 md:px-6">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
        <p className="mt-0.5 text-[14px] text-ink-muted">
          A new person gets an email with a link to choose a password. {about}
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(false);
        }}
        className="flex flex-col gap-5 p-5 md:p-6"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-name" className="text-[14px] font-medium text-ink">Full name</label>
            <input
              id="staff-name"
              required
              minLength={2}
              maxLength={80}
              placeholder={`e.g. ${example}`}
              value={form.full_name}
              onChange={set('full_name')}
              className={FIELD}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-email" className="text-[14px] font-medium text-ink">Email</label>
            <input
              id="staff-email"
              type="email"
              required
              maxLength={100}
              placeholder="e.g. name@example.com"
              value={form.email}
              onChange={set('email')}
              className={FIELD}
            />
          </div>
        </div>
        {problem && (
          <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] text-danger">
            {problem}
          </p>
        )}
        {found ? (
          <div role="alert" className="flex flex-col gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[15px] text-warn">
            <p>
              {found.email} already has an account in the name of <strong>{found.name}</strong>.{' '}
              {warning}
            </p>
            <div className="flex flex-wrap gap-2">
              <RollButton type="button" className={BUTTON} onClick={() => setFound(null)}>
                Go back
              </RollButton>
              <RollButton type="button" className={BUTTON} disabled={saving} onClick={() => send(true)}>
                Yes, make them {role}
              </RollButton>
            </div>
          </div>
        ) : (
          <div>
            <RollButton type="submit" className={MAIN_BUTTON} disabled={saving}>
              {saving ? 'Adding…' : button}
            </RollButton>
          </div>
        )}
      </form>
    </section>
  );
}
