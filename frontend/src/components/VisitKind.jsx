import React from 'react';
import { Video } from 'lucide-react';

const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';

/** At the clinic or by video, for a doctor who offers both. */
export function VisitKind({ video, onPick, className = '' }) {
  return (
    <div role="group" aria-label="How is the visit?" className={`flex flex-wrap gap-2 ${className}`}>
      {[
        [false, 'At the clinic'],
        [true, 'By video'],
      ].map(([value, label]) => (
        <button
          key={label}
          type="button"
          aria-pressed={video === value}
          onClick={() => onPick(value)}
          className={`inline-flex min-h-10.5 cursor-pointer items-center gap-2 rounded-lg border px-4 text-[14px] font-medium transition ${chosen(video === value)}`}
        >
          {value && <Video className="h-4 w-4" />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** Marks a video visit in a list. */
export function VideoTag({ row }) {
  if (!row.video) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-2.5 py-0.5 text-[12px] font-medium text-ink">
      <Video className="h-3.5 w-3.5" />
      Video visit
    </span>
  );
}
