import React from 'react';
import { AlertTriangle, HelpCircle, Info, Pill, Sparkles } from 'lucide-react';

export function ReportSummaryCard({ report, heading = 'AI summary' }) {
  const s = report?.summary || {};
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-line bg-subtle px-3.5 py-2.5 text-[12.5px] text-ink-secondary">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
        <span>
          {report?.notice ||
            'AI-extracted summary. Not medical advice or a diagnosis. Verify against the original document.'}
        </span>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-ink">{heading}</h3>
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
            <Sparkles className="h-3 w-3" />
            {report?.summary_source === 'llm' ? 'AI model' : 'Structured extraction'}
          </span>
        </div>
        <p className="text-[13.5px] leading-relaxed text-ink-secondary">{s.overview}</p>
      </div>

      {s.flagged_values?.length > 0 && (
        <div className="rounded-xl border border-danger-line bg-danger-soft p-3.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-danger">
            <AlertTriangle className="h-3.5 w-3.5" />
            Flagged / abnormal values
          </div>
          <ul className="flex flex-col gap-1 text-[13px] text-danger">
            {s.flagged_values.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {s.flagged_text?.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-[12.5px] font-semibold text-ink">The report also says</h4>
          <ul className="flex flex-col gap-1 text-[13px] text-ink-secondary">
            {s.flagged_text.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {s.medications?.length > 0 && (
        <div className="rounded-xl border border-line bg-canvas p-3.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
            <Pill className="h-3.5 w-3.5" />
            Medications mentioned
          </div>
          <ul className="flex flex-col gap-1 text-[13px] text-ink-secondary">
            {s.medications.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {s.key_findings?.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-[12.5px] font-semibold text-ink">Key findings</h4>
          <ul className="flex flex-col gap-1 text-[13px] text-ink-secondary">
            {s.key_findings.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {s.questions_for_clinic?.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
            <HelpCircle className="h-3.5 w-3.5" />
            Suggested questions for clinician
          </div>
          <ul className="flex flex-col gap-1 text-[13px] text-ink-secondary">
            {s.questions_for_clinic.map((item, i) => (
              <li key={i}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      {s.uncertainties?.length > 0 && (
        <div className="border-t border-line-subtle pt-3 text-[12px] text-ink-muted">
          <strong className="font-medium text-ink-secondary">Limitations:</strong>{' '}
          {s.uncertainties.join(' ')}
        </div>
      )}
    </div>
  );
}
