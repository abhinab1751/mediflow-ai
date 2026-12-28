import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { formatDate } from '../lib/utils.js';
import { ForPatient } from './ForPatient.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'inline-flex h-9 cursor-pointer items-center rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

/** The AI is asked only when the doctor presses the button, never when the brief refreshes. */
export function AiSummary({ intakeId, summary, urgent, language, onWritten }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const write = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api.writeSummary(intakeId);
      await onWritten();
    } catch (err) {
      setProblem(err.message || 'Could not write the summary. Use the facts above.');
    }
    setBusy(false);
  };

  if (urgent) {
    return (
      <p className="text-ink-secondary">
        Not used for urgent patients. Please see this patient first.
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3">
      {summary?.outdated && (
        <p className="font-medium text-warn">
          Out of date: the record or the checks changed after this was written.
        </p>
      )}
      {summary && (
        <>
          <ul
            className={`flex list-disc flex-col gap-1.5 pl-4 ${summary.outdated ? 'text-ink-muted' : ''}`}
          >
            {summary.sentences.map((sentence) => (
              <li key={sentence.text} className="break-words">
                {sentence.text}
              </li>
            ))}
          </ul>
          {summary.left_out.length > 0 && (
            <div className="break-words font-medium text-warn">
              Not in this summary:
              <ul className="list-disc pl-4 font-normal">
                {summary.left_out.map((fact) => (
                  <li key={fact}>{fact}</li>
                ))}
              </ul>
            </div>
          )}
          <details className="w-full text-[12.5px] text-ink-secondary">
            <summary className="cursor-pointer">Where each sentence comes from</summary>
            <ol className="mt-1.5 flex list-decimal flex-col gap-1.5 pl-5">
              {summary.sentences.map((sentence) => (
                <li key={sentence.text} className="break-words">
                  {sentence.from.join(' ')}
                </li>
              ))}
            </ol>
          </details>
          <p className="text-[12px] text-ink-muted">
            AI draft, written {formatDate(summary.written_at)} by {summary.model_id}.
            {summary.dropped > 0 &&
              ` Sentences left out because they did not pass the checks: ${summary.dropped}.`}
          </p>
        </>
      )}
      {(!summary || summary.outdated) && (
        <RollButton type="button" className={BUTTON} disabled={busy} onClick={write}>
          {busy ? 'Writing…' : summary ? 'Write again' : 'Write summary'}
        </RollButton>
      )}
      {problem && (
        <p role="alert" className="font-medium text-danger">
          {problem}
        </p>
      )}
      {summary && (
        <ForPatient
          key={summary.id}
          intakeId={intakeId}
          summary={summary}
          language={language}
          onChanged={onWritten}
        />
      )}
    </div>
  );
}
