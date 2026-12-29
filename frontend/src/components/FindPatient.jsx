import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../lib/api.js';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
const LABEL = 'text-[14px] font-medium text-ink';
const MOST_FOUND = 10; // the server sends no more than this

export function Problem({ text }) {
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
          this. Reception sees only your name, your number, your times and your bed if you stay in the
          hospital. You can ask us to stop at any time. Do you agree?”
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
export function FindPatient({ onChoose }) {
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
