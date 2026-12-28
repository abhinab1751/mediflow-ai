import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { WARNING_LABEL } from '../lib/safety.js';
import { formatDate } from '../lib/utils.js';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-4.5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
// A check that did not run must never look like "clear".
const CHECK = {
  alert: 'The AI safety check found a warning sign.',
  clear: 'No warning sign was found. That does not mean the patient is safe.',
  unavailable: 'The AI safety check did not run. Only the fixed rules looked at this.',
  demo: 'Demo mode has no AI safety check. Only the fixed rules looked at this.',
};

function Concern({ row, onOpenBrief, onSaved }) {
  const { showToast } = useToast();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (text) => {
    setBusy(true);
    try {
      await api.readConcern(row.id, text);
      showToast(text ? 'Answer sent. The patient sees it in MediFlow.' : 'Marked as read.');
      setAnswer('');
      await onSaved();
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    setBusy(false);
  };

  return (
    <article
      className={`flex flex-col gap-3 rounded-3xl border bg-elevated p-5 text-[15px] text-ink md:p-6 ${
        row.urgent && !row.read_at ? 'border-danger' : 'border-line'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-[17px] font-semibold">{row.patient}</h2>
        {row.urgent && !row.read_at && (
          <span className="rounded-full bg-[#b42318] px-3 py-0.5 text-[13px] font-semibold text-white">Urgent</span>
        )}
        <span className="text-[14px] text-ink-muted">{formatDate(row.sent_at)}</span>
        {row.flags.map((flag) => (
          <span key={flag} className="rounded-full border border-danger-line bg-danger-soft px-3 py-0.5 text-[13px] font-medium text-danger">
            {WARNING_LABEL[flag] || flag}
          </span>
        ))}
      </div>
      <p lang="" className="whitespace-pre-wrap break-words font-serif text-[22px] leading-[1.38]">“{row.text}”</p>
      <div className="flex flex-col gap-0.5 text-[14px] text-ink-secondary">
        <p>
          {row.medicines.length
            ? `Prescribed here and not finished: ${row.medicines.join(', ')}`
            : 'No medicine prescribed here that is still being taken.'}
        </p>
        {row.urgent && <p>The patient was told at once to call 112 or go to an emergency department.</p>}
        {CHECK[row.ai_check] && <p className={['unavailable', 'demo'].includes(row.ai_check) ? 'text-warn' : ''}>{CHECK[row.ai_check]}</p>}
        {row.read_at && <p>Read by {row.read_by}, {formatDate(row.read_at)}</p>}
      </div>
      {row.answer && (
        <p className="whitespace-pre-wrap break-words">
          <span className="font-medium">Answer to the patient:</span> {row.answer}
        </p>
      )}
      {!row.answer && (
        <textarea
          aria-label={`Answer to ${row.patient}`}
          rows={2}
          maxLength={500}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Answer to the patient (optional). No AI writes or changes it."
          className="resize-y rounded-2xl border border-line-strong bg-surface px-4 py-3 text-[15px] leading-relaxed text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
        />
      )}
      <div className="flex flex-wrap gap-2">
        {!row.answer && (
          <RollButton type="button" className={MAIN_BUTTON} disabled={busy || !answer.trim()} onClick={() => save(answer.trim())}>
            Send the answer
          </RollButton>
        )}
        {!row.read_at && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => save('')}>
            Mark as read
          </RollButton>
        )}
        {row.intake_id && (
          <RollButton type="button" className={BUTTON} onClick={() => onOpenBrief(row.intake_id)}>
            Open the last notes
          </RollButton>
        )}
      </div>
    </article>
  );
}

/** Health messages that patients wrote to the assistant. Every doctor sees all of them. */
export function ConcernsPanel({ concerns, onOpenBrief }) {
  const { rows, failed, reload } = concerns;
  return (
    <>
      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          {rows ? 'Could not refresh. This list may be out of date.' : 'Messages could not be loaded.'}
        </p>
      )}
      <section className="flex max-w-[820px] flex-col gap-4">
        <p className="text-[15px] leading-relaxed text-ink-secondary">
          In the patient&apos;s own words. The assistant gave no advice. Every doctor here sees this list,
          and messages that were read stay for 7 days.
        </p>
        {rows?.length ? (
          rows.map((row) => <Concern key={row.id} row={row} onOpenBrief={onOpenBrief} onSaved={reload} />)
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-3xl border border-line bg-elevated px-6 py-12 text-center">
            <MessageSquare className="h-5 w-5 text-ink-muted" />
            <p className="text-[15px] text-ink-secondary">
              {rows ? 'No messages.' : failed ? 'Not available.' : 'Loading…'}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
