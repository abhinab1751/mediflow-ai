import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { formatShortDate } from '../lib/utils.js';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

export function KnowledgePanel({ results, sourcesData, onSearch }) {
  const [query, setQuery] = useState('');
  const disclaimer =
    results?.disclaimer ||
    sourcesData?.disclaimer ||
    'Educational information from the sources shown. It is not individual medical advice.';

  const submit = (e) => {
    e.preventDefault();
    if (query.trim().length >= 3) onSearch(query.trim());
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Approved health guides
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">{disclaimer}</p>
        </div>
        <div className="p-6">
          <form onSubmit={submit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search fluids, sleep, hand washing…"
                minLength={3}
                required
                className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
              />
            </div>
            <RollButton
              type="submit"
              className="inline-flex h-10 cursor-pointer items-center rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
            >
              Search
            </RollButton>
          </form>

          {results && (
            <div className="mt-5 flex flex-col gap-3">
              {results.evidence_found ? (
                results.results.map((r) => (
                  <article
                    key={r.chunk_id}
                    className="rounded-xl border border-line bg-canvas p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-[14px] font-semibold text-ink">
                        {r.section || r.source.title}
                      </h3>
                      <span className="shrink-0 rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-secondary">
                        Match {Math.round(r.coverage * 100)}%
                      </span>
                    </div>
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
                      {r.passage}
                    </p>
                    <div className="mt-2 text-[12px] text-ink-muted">
                      {r.source.title} · {r.source.publisher}
                    </div>
                  </article>
                ))
              ) : (
                <p className="py-6 text-center text-[13px] text-ink-secondary">
                  {results.message || 'No matching passages found.'}
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Approved sources
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            Knowledge base version: {sourcesData?.knowledge_base_version || '—'}
          </p>
        </div>
        {!sourcesData?.sources?.length && (
          <EmptyState
            loaded={Boolean(sourcesData?.sources)}
            failed={sourcesData?.failed}
            icon="book"
            title="No approved sources yet"
            text="Health guides show up here after a doctor approves them."
          />
        )}
        <div className={`overflow-x-auto ${sourcesData?.sources?.length ? '' : 'hidden'}`}>
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-subtle text-[11.5px] font-medium text-ink-muted">
                <th className="px-6 py-2.5">Title</th>
                <th className="px-6 py-2.5">Category</th>
                <th className="px-6 py-2.5">Published</th>
                <th className="px-6 py-2.5">Version</th>
              </tr>
            </thead>
            <tbody>
              {sourcesData?.sources?.map((s) => (
                <tr key={s.id} className="border-b border-line-subtle last:border-none">
                  <td className="min-w-[230px] px-6 py-3.5">
                    <div className="text-[13.5px] font-medium text-ink">{s.title}</div>
                    <div className="text-[12px] text-ink-muted">{s.publisher}</div>
                  </td>
                  <td className="px-6 py-3.5">
                    <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11.5px] font-medium text-ink-secondary">
                      {s.category || 'education'}
                    </span>
                  </td>
                  <td className="px-6 py-3.5 text-[13px] text-ink-secondary">
                    {formatShortDate(s.published_on)}
                  </td>
                  <td className="px-6 py-3.5 text-[13px] tabular-nums text-ink-muted">
                    {s.version || '1.0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
