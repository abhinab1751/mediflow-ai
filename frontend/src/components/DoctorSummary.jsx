import React from 'react';
import { doctorLines } from '../lib/summaryText.js';

const TONE = { danger: 'font-medium text-danger', warn: 'font-medium text-warn' };

/** The newest facts about the patient, to read in a few seconds. */
export function DoctorSummary({ record }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[130px_1fr] print:grid-cols-[130px_1fr] print:gap-y-1">
      {doctorLines(record).map((line) => (
        <React.Fragment key={line.label}>
          <dt className="text-ink-muted">{line.label}</dt>
          <dd className={`min-w-0 break-words ${TONE[line.tone] || 'text-ink'}`}>
            {line.items.map((item, index) => (
              <div key={index}>{item}</div>
            ))}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
