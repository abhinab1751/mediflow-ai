import React from 'react';
import { Trash2 } from 'lucide-react';
import { FOOD, FORMS, FREQUENCY, suggestedQuantity } from '../lib/prescription.js';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';

/** One medicine. The total is filled in for tablets until the doctor types another one. */
export function MedicineRow({ index, medicine, onChange, onRemove }) {
  const id = (field) => `medicine_${index}_${field}`;

  const set = (field, value) => {
    const next = { ...medicine, [field]: value };
    // An empty form comes from a draft: then what the notes say about the dose stays.
    if (field === 'form' && medicine.form) {
      next.dose = ['tablet', 'capsule'].includes(value) ? `1 ${value}` : '';
    }
    if (field === 'frequency' && value === 'once') next.days = 1;
    const wasSuggested = !medicine.quantity || medicine.quantity === suggestedQuantity(medicine);
    if (field !== 'quantity' && wasSuggested) next.quantity = suggestedQuantity(next);
    onChange(next);
  };

  const input = (field, label, props = {}) => (
    <div className={`flex flex-col gap-1.5 ${props.wide || ''}`}>
      <label htmlFor={id(field)} className="text-[12px] font-medium text-ink">
        {label}
      </label>
      <input
        id={id(field)}
        className={FIELD}
        value={medicine[field]}
        onChange={(e) => set(field, e.target.value)}
        maxLength={props.max}
        placeholder={props.placeholder}
        type={props.type || 'text'}
        min={props.min}
        disabled={props.disabled}
        autoComplete="off"
      />
    </div>
  );
  const select = (field, label, options, wide = '') => (
    <div className={`flex flex-col gap-1.5 ${wide}`}>
      <label htmlFor={id(field)} className="text-[12px] font-medium text-ink">
        {label}
      </label>
      <select id={id(field)} className={FIELD} value={medicine[field]} onChange={(e) => set(field, e.target.value)}>
        {!medicine[field] && <option value="">Choose…</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="rounded-xl border border-line bg-canvas p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-ink">Medicine {index + 1}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove medicine ${index + 1}`}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-secondary hover:bg-hover hover:text-danger"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        {input('name', 'Generic name', { max: 80, placeholder: 'e.g. Cetirizine', wide: 'col-span-2' })}
        {input('strength', 'Strength', { max: 40, placeholder: 'e.g. 10 mg' })}
        {select('form', 'Form', FORMS.map((f) => [f, f[0].toUpperCase() + f.slice(1)]))}
        {input('brand', 'Brand (optional)', { max: 60, wide: 'col-span-2' })}
        {input('dose', 'Each time', { max: 40, placeholder: 'e.g. 5 ml' })}
        {select('frequency', 'When', Object.entries(FREQUENCY).map(([k, v]) => [k, v.label]), 'col-span-1 sm:col-span-2')}
        {select('food', 'Food', Object.entries(FOOD))}
        {input('days', 'Days', { type: 'number', min: 1, disabled: medicine.frequency === 'once' })}
        {input('quantity', 'Total', { max: 40, placeholder: 'e.g. 1 bottle' })}
        {input('note', medicine.frequency === 'needed' ? 'Most in one day, and why to take it' : 'Note (optional)', {
          max: 150,
          wide: 'col-span-2 sm:col-span-6',
        })}
      </div>
    </div>
  );
}
