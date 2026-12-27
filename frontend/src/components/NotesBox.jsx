import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { EXAMPLE_NOTES, MAX_NOTES } from '../lib/doctorNotes.js';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

function Points({ title, items, className }) {
  if (!items.length) return null;
  return (
    <div className={`rounded-xl border px-4 py-3 text-[13px] ${className}`}>
      <strong className="font-semibold">{title}</strong>
      <ul className="mt-1 flex list-disc flex-col gap-0.5 break-words pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The doctor's short notes, and what to look at after the draft is made. One AI request fills in
 * the prescription and the test order. Nothing is sent from here.
 */
export function NotesBox({ intakeId, notes, onNotes, blocked, replaces, missing, optional, other }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const { text, draft } = notes;

  const make = async () => {
    setBusy(true);
    try {
      onNotes({ text, draft: await api.draftFromNotes(intakeId, text.trim()), done: [] });
      showToast('The draft is ready. Please check every line.');
    } catch (err) {
      showToast(err.message || 'Could not make a draft. Fill in the page yourself.', 'danger');
    }
    setBusy(false);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] text-ink">
          <Sparkles className="h-4 w-4" />
          Start from your short notes
        </h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          The AI only sorts your own words into the prescription and the test order. It never chooses a
          medicine or a dose, and nothing goes to the patient until you approve it.
        </p>
      </div>
      <div className="flex flex-col gap-3 p-6">
        <textarea
          aria-label="Your short notes"
          maxLength={MAX_NOTES}
          value={text}
          disabled={busy}
          onChange={(e) => onNotes({ ...notes, text: e.target.value })}
          placeholder={`For example: ${EXAMPLE_NOTES}`}
          className="min-h-[96px] rounded-lg border border-line bg-surface p-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <RollButton
            type="button"
            disabled={busy || blocked || text.trim().length < 5}
            onClick={make}
            className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            {busy ? 'Making the draft…' : 'Make a draft'}
          </RollButton>
          {!text && (
            <RollButton type="button" className={BUTTON} onClick={() => onNotes({ ...notes, text: EXAMPLE_NOTES })}>
              Use made-up example notes
            </RollButton>
          )}
          <span className="text-[12.5px] text-ink-secondary">
            {busy
              ? 'This can take up to a minute.'
              : replaces
                ? 'This replaces what is filled in below.'
                : "Please leave out the patient's name."}
          </span>
        </div>
        {draft && !busy && (
          <>
            <Points title="Please check" items={draft.notices} className="border-warn-line bg-warn-soft text-warn" />
            <Points
              title="In your notes, but not used"
              items={draft.not_used}
              className="border-warn-line bg-warn-soft text-warn"
            />
            <Points title="Still missing" items={missing} className="border-line-strong bg-active text-ink" />
            <Points title="You may also want to add" items={optional} className="border-line text-ink-secondary" />
            {other && (
              <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-ink">
                <span className="min-w-0 break-words">{other.text}</span>
                <RollButton type="button" className={BUTTON} onClick={other.onOpen}>
                  {other.label}
                </RollButton>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
