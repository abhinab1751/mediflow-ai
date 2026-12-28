import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { rupees } from '../lib/tests.js';
import { formatShortDate } from '../lib/utils.js';
import { useToast } from '../context/ToastContext.jsx';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const MOST = 1000000;

function PriceRow({ item, onSaved }) {
  const { showToast } = useToast();
  const [text, setText] = useState(String(item.price));
  const [saving, setSaving] = useState(false);
  const price = Number(text);
  const valid = /^\d+$/.test(text) && price >= 1 && price <= MOST;
  const changed = valid && price !== item.price;

  const submit = async (e) => {
    e.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    try {
      const saved = await api.setPrice(item.key, price);
      onSaved(saved);
      showToast(`${item.name} now costs ${rupees(saved.price)}.`);
    } catch (err) {
      showToast(err.message || 'Could not save the price.', 'danger');
    }
    setSaving(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-line px-5 py-4.5 md:px-6 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <label htmlFor={`price-${item.key}`} className="text-[16px] font-medium text-ink">
          {item.name}
        </label>
        <p className="mt-0.5 text-[14px] text-ink-secondary">
          {item.changed_at
            ? `${rupees(item.price)} since ${formatShortDate(item.changed_at)}, set by ${item.changed_by}`
            : `${rupees(item.price)}, the starting price`}
        </p>
        {!valid && (
          <p role="alert" className="mt-1 text-[14px] text-danger">
            Write a whole number of rupees, from 1 to {MOST.toLocaleString('en-IN')}.
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[16px] text-ink-secondary">₹</span>
        <input
          id={`price-${item.key}`}
          inputMode="numeric"
          value={text}
          onChange={(e) => setText(e.target.value.trim())}
          className="h-10.5 w-28 rounded-xl border border-line bg-surface px-3.5 text-right text-[15.5px] tabular-nums text-ink outline-none transition hover:border-line-strong focus:border-ink"
        />
        <RollButton
          type="submit"
          disabled={!changed || saving}
          aria-label={`Save the price of ${item.name}`}
          className="h-10.5 cursor-pointer rounded-full bg-action px-5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50"
        >
          Save
        </RollButton>
      </div>
    </form>
  );
}

export function AdminPrices() {
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    try {
      setItems(await api.adminPrices());
    } catch (err) {
      setProblem(err.message || 'The prices could not be loaded.');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (problem) {
    return (
      <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
        {problem}
      </p>
    );
  }
  if (!items) return <Loading card rows={4} />;
  return (
    <section className="overflow-hidden rounded-3xl border border-line bg-elevated">
      <div className="border-b border-line px-5 py-4.5 md:px-6">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Health check-ups</h2>
        <p className="mt-0.5 text-[14px] text-ink-muted">
          A new price shows on the website at once. Check-ups that are already booked keep their old
          price.
        </p>
      </div>
      {items.map((item) => (
        <PriceRow
          key={item.key}
          item={item}
          onSaved={(saved) => setItems((all) => all.map((x) => (x.key === saved.key ? saved : x)))}
        />
      ))}
    </section>
  );
}
