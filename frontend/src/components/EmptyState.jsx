import React from 'react';
import { ClinicIcon } from './ClinicIcon.jsx';

const WIDTHS = ['w-2/5', 'w-3/5', 'w-1/2', 'w-1/3'];

/** Gray lines in the shape of a list. They show only when loading takes a moment (index.css). */
export function Loading({ rows = 3, label = 'Loading…', card = false, className = '' }) {
  return (
    <div
      role="status"
      className={`skeleton flex flex-col gap-6 px-6 py-7 ${card ? 'rounded-3xl border border-line bg-elevated' : ''} ${className}`}
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="flex items-center gap-4">
          <span className="h-11 w-11 shrink-0 rounded-2xl bg-active" />
          <span className="flex min-w-0 flex-1 flex-col gap-2.5">
            <span className={`h-3.5 rounded-full bg-active ${WIDTHS[n % WIDTHS.length]}`} />
            <span className={`h-3 rounded-full bg-subtle ${WIDTHS[(n + 1) % WIDTHS.length]}`} />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Stands where a list has no rows. An empty list and a list that did not load must never look the
 * same. icon is a name in ClinicIcon. children: a button or a link for what to do next.
 */
export function EmptyState({
  loaded = true,
  failed = false,
  icon,
  title,
  text,
  loadingText,
  failedText = 'Not available right now.',
  card = false,
  children,
}) {
  if (!loaded && !failed) return <Loading label={loadingText} card={card} />;
  return (
    <div
      className={`flex flex-col items-center px-6 py-11 text-center ${card ? 'rounded-3xl border border-line bg-elevated' : ''}`}
    >
      <ClinicIcon name={loaded ? icon : 'alert'} className="h-11 w-11" />
      <p className="mt-4 text-[16.5px] font-semibold tracking-[-0.015em] text-ink">{loaded ? title : failedText}</p>
      {loaded && text && <p className="mt-1.5 max-w-[420px] text-balance text-[14.5px] leading-relaxed text-ink-secondary">{text}</p>}
      {loaded && children && <div className="mt-5">{children}</div>}
    </div>
  );
}
