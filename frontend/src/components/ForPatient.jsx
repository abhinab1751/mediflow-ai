import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { dayLabel } from '../lib/appointments.js';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'inline-flex h-9 cursor-pointer items-center rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'inline-flex h-9 cursor-pointer items-center rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';

/** The patient's version. The patient sees nothing until the doctor presses Approve. */
export function ForPatient({ intakeId, summary, language, onChanged }) {
  const [text, setText] = useState(summary.patient_draft);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const sees = summary.patient_sees;

  const run = async (request) => {
    setBusy(true);
    setProblem('');
    try {
      await request();
    } catch (err) {
      setProblem(err.message || 'That did not work. Please try again.');
    }
    await onChanged();
    setBusy(false);
  };

  return (
    <div className="w-full border-t border-line pt-3">
      <h4 className="text-[13px] font-semibold text-ink">For the patient</h4>
      {sees ? (
        <>
          <p className="text-[12px] text-ink-muted">
            The patient sees this now. Approved by {sees.doctor}, {dayLabel(sees.day)}. It disappears
            when their medicines, tests or visits change.
          </p>
          <p className="mt-2 whitespace-pre-wrap break-words">{sees.text}</p>
          <RollButton
            type="button"
            className={`${BUTTON} mt-3`}
            disabled={busy}
            onClick={() => run(() => api.takeBackSummary(intakeId, sees.id))}
          >
            Take back
          </RollButton>
        </>
      ) : summary.outdated ? (
        <p className="text-[13px] text-ink-secondary">
          The patient sees no approved text. Press Write again to get a new draft.
        </p>
      ) : (
        <>
          <p className="text-[12px] text-ink-muted">
            The patient does not see this yet. Read and correct every line, then approve it.
          </p>
          {language && language !== 'English' && (
            <p className="mt-1 text-[13px] font-medium text-warn">
              This patient reads {language}. The draft is in English and is not translated, so you can
              write it in {language} here.
            </p>
          )}
          <textarea
            aria-label="Text for the patient"
            rows={7}
            maxLength={3000}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="mt-2 w-full rounded-lg border border-line bg-elevated px-3 py-2 text-[13.5px] leading-relaxed text-ink"
          />
          <RollButton
            type="button"
            className={`${MAIN_BUTTON} mt-2`}
            disabled={busy || text.trim().length < 3}
            onClick={() => run(() => api.approveSummary(intakeId, summary.id, text))}
          >
            Approve and show to the patient
          </RollButton>
        </>
      )}
      {problem && (
        <p role="alert" className="mt-2 font-medium text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
