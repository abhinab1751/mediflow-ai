import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { FOUND_BY, noteAsText, pregnancyLine } from '../lib/handover.js';
import { WARNING_LABEL } from '../lib/safety.js';
import { formatDate } from '../lib/utils.js';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 10000;
const BUTTON =
  'h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink transition hover:bg-hover';

function minutesSince(iso) {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
}

function Status({ item }) {
  if (item.status === 'arrived') {
    return (
      <span className="rounded-full border border-success-line bg-success-soft px-2.5 py-0.5 text-[11.5px] font-medium text-success">
        Arrived {formatDate(item.arrived_at)}
      </span>
    );
  }
  if (item.status === 'seen') {
    return (
      <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11.5px] font-medium text-ink-secondary">
        Seen {formatDate(item.seen_at)}
      </span>
    );
  }
  return (
    <span className="rounded-full border border-danger-line bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-medium text-danger">
      Nobody has opened this yet · {minutesSince(item.sent_at)} min
    </span>
  );
}

export function HandoverPanel() {
  const { showToast } = useToast();
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api.listHandovers());
      setFailed(false);
    } catch {
      setFailed(true); // an old list must not look up to date
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const mark = async (item, step) => {
    try {
      await api.markHandover(item.handover_id, step);
      await load();
    } catch (err) {
      showToast(err.message || 'Could not update the note.', 'danger');
    }
  };

  const copy = async (item) => {
    try {
      await navigator.clipboard.writeText(noteAsText(item.note));
      showToast('Note copied.');
    } catch {
      showToast('Could not copy the note.', 'danger');
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
          Incoming handover notes
        </h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          Demo hospital screen with made-up cases. It refreshes every 10 seconds.
        </p>
        {failed && (
          <p role="alert" className="mt-2 text-[12.5px] font-medium text-danger">
            Could not refresh. This list may be out of date.
          </p>
        )}
      </div>
      {!items?.length && (
        <EmptyState
          loaded={Boolean(items)}
          failed={failed}
          icon="checklist"
          title="No handover notes"
          text="Notes about urgent patients on their way to the hospital show up here."
        />
      )}
      {items?.map((item) => (
        <article
          key={item.handover_id}
          className={`border-b border-l-4 border-b-line px-6 py-5 last:border-b-0 ${
            item.status === 'waiting' ? 'border-l-danger' : 'border-l-transparent'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Status item={item} />
              {item.facts_added_after_seen && (
                <span className="rounded-full border border-warn-line bg-warn-soft px-2.5 py-0.5 text-[11.5px] font-medium text-warn">
                  New facts added after it was seen
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <RollButton type="button" className={BUTTON} onClick={() => copy(item)}>
                Copy as text
              </RollButton>
              {item.status === 'waiting' && (
                <RollButton type="button" className={BUTTON} onClick={() => mark(item, 'seen')}>
                  Mark as seen
                </RollButton>
              )}
              {item.status !== 'arrived' && (
                <RollButton type="button" className={BUTTON} onClick={() => mark(item, 'arrived')}>
                  Patient arrived
                </RollButton>
              )}
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="font-medium text-ink-muted">Danger signs</dt>
            <dd className="text-ink">
              {item.note.signs.map((s) => (
                <div key={s.sign}>
                  <strong className="font-semibold">{WARNING_LABEL[s.sign] || s.sign}</strong>
                  <span className="text-ink-muted"> · {FOUND_BY[s.found_by]}</span>
                </div>
              ))}
            </dd>
            <dt className="font-medium text-ink-muted">Patient’s words</dt>
            <dd className="break-words text-ink">“{item.note.patient_words}”</dd>
            <dt className="font-medium text-ink-muted">Patient</dt>
            <dd className="text-ink">
              {item.patient} · {item.note.age_years} years
            </dd>
            <dt className="font-medium text-ink-muted">Pregnancy</dt>
            <dd className="text-ink">{pregnancyLine(item.note)}</dd>
            <dt className="font-medium text-ink-muted">Started</dt>
            <dd className="break-words text-ink">
              {item.note.started || 'Not known'}
              <span className="text-ink-muted"> · {item.note.duration_days} day(s) on the form</span>
            </dd>
            <dt className="font-medium text-ink-muted">Not known</dt>
            <dd className="text-ink-secondary">{item.note.unknown.join(', ')}</dd>
            <dt className="font-medium text-ink-muted">Sent</dt>
            <dd className="text-ink">{formatDate(item.sent_at)}</dd>
          </dl>
        </article>
      ))}
    </section>
  );
}
