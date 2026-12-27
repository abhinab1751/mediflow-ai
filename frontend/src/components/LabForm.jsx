import React, { useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { EMPTY_LAB, EXAMPLE_LAB } from '../lib/tests.js';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const FIELDS = [
  ['name', 'Name of the lab', 'e.g. Demo Hospital Lab', 2, 100],
  ['address', 'Address, with the floor or room', 'e.g. Ground floor, 1 Test Road, Kolkata', 5, 200],
  ['hours', 'Open (optional)', 'e.g. Monday to Saturday, 7 AM to 6 PM', 0, 100],
  ['phone', 'Phone (optional)', 'Made-up in this test version', 0, 30],
];
const HEAD = 'text-[12px] font-medium text-ink-secondary';

/** Adds or changes one lab on the clinic's own list. */
export function LabForm({ lab, onSaved, onClose }) {
  const { showToast } = useToast();
  const id = useRef(lab?.id || crypto.randomUUID());
  const [form, setForm] = useState(() => {
    const { id: _id, ...fields } = lab || EMPTY_LAB;
    return fields;
  });
  const [saving, setSaving] = useState(false);

  const setTest = (index, field, value) =>
    setForm({
      ...form,
      tests: form.tests.map((t, i) => (i === index ? { ...t, [field]: value } : t)),
    });

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api.saveLab(id.current, form);
      showToast('Lab saved.');
      onSaved();
    } catch (err) {
      showToast(err.message || 'Could not save this lab.', 'danger');
      setSaving(false);
    }
  };

  const names = form.tests.map((t) => t.name.trim().toLowerCase());
  const twice = names.find((name, i) => name && names.indexOf(name) !== i);

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
          {lab ? 'Change lab' : 'Add a lab'}
        </h2>
        {!lab && (
          <RollButton type="button" className={BUTTON} onClick={() => setForm(EXAMPLE_LAB)}>
            Fill in a made-up example
          </RollButton>
        )}
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {FIELDS.map(([field, label, placeholder, min, max]) => (
            <div key={field} className="flex flex-col gap-1.5">
              <label htmlFor={`lab_${field}`} className="text-[12.5px] font-medium text-ink">
                {label}
              </label>
              <input
                id={`lab_${field}`}
                required={min > 0}
                minLength={min || undefined}
                maxLength={max}
                placeholder={placeholder}
                value={form[field]}
                onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                className={FIELD}
              />
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-[12.5px] font-medium text-ink">Tests this lab does</span>
          <div className={`hidden gap-2.5 sm:grid sm:grid-cols-[1fr_110px_1.5fr_36px] ${HEAD}`}>
            <span>Test</span>
            <span>Price (₹)</span>
            <span>How to prepare</span>
          </div>
          {form.tests.map((test, index) => (
            <div key={index} className="grid grid-cols-[1fr_110px_36px] gap-2.5 sm:grid-cols-[1fr_110px_1.5fr_36px]">
              <input
                required
                minLength={2}
                maxLength={80}
                aria-label={`Name of test ${index + 1}`}
                placeholder="e.g. CBC"
                className={FIELD}
                value={test.name}
                onChange={(e) => setTest(index, 'name', e.target.value)}
              />
              <input
                type="number"
                min={0}
                max={500000}
                step={1}
                aria-label={`Price of test ${index + 1}`}
                placeholder="Optional"
                className={FIELD}
                value={test.price ?? ''}
                onChange={(e) => setTest(index, 'price', e.target.value === '' ? null : Number(e.target.value))}
              />
              <input
                maxLength={200}
                aria-label={`How to prepare for test ${index + 1}`}
                placeholder="How to prepare (optional)"
                className={`${FIELD} order-last col-span-3 sm:order-none sm:col-span-1`}
                value={test.prep}
                onChange={(e) => setTest(index, 'prep', e.target.value)}
              />
              <button
                type="button"
                aria-label={`Remove test ${index + 1}`}
                disabled={form.tests.length === 1}
                onClick={() => setForm({ ...form, tests: form.tests.filter((_, i) => i !== index) })}
                className="flex h-10 w-9 cursor-pointer items-center justify-center rounded-lg text-ink-secondary transition hover:bg-hover disabled:cursor-default disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div>
            <RollButton
              type="button"
              className={BUTTON}
              disabled={form.tests.length >= 100}
              onClick={() => setForm({ ...form, tests: [...form.tests, { name: '', price: null, prep: '' }] })}
            >
              <Plus className="h-3.5 w-3.5" />
              Add test
            </RollButton>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={form.active}
            onChange={(e) => setForm({ ...form, active: e.target.checked })}
          />
          Doctors can send patients here
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <RollButton
            type="submit"
            disabled={saving || Boolean(twice)}
            className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            Save lab
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={onClose}>
            Close
          </RollButton>
          {twice && <span className="text-[12.5px] text-danger">“{twice}” is on the list twice.</span>}
        </div>
      </form>
    </section>
  );
}
