import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel } from '../lib/appointments.js';
import {
  PREGNANCY_OPTIONS,
  PREGNANCY_SIGNS,
  WARNING_LABEL,
  WARNING_SIGNS,
  checkSafetyLocal,
} from '../lib/safety.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink disabled:opacity-50';
const AREA = `${FIELD} h-auto min-h-[72px] py-2.5`;
const BUTTON =
  'h-10 cursor-pointer rounded-lg border border-line bg-elevated px-4 text-[13px] font-medium text-ink transition hover:bg-hover';

function Field({ id, label, last, wide, children }) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? 'sm:col-span-3' : ''}`}>
      <label htmlFor={id} className="text-[12.5px] font-medium text-ink">
        {label}
      </label>
      {children}
      {last && <span className="break-words text-[12.5px] text-ink-secondary">Last time: {last}</span>}
    </div>
  );
}

/** For a patient without an account: the doctor asks the questions of the health form. */
export function DeskVisitForm({ row, onClose, onStarted }) {
  const { showToast } = useToast();
  const [form, setForm] = useState({
    age_years: '',
    duration_days: '',
    main_concern: row.reason,
    pregnancy_status: '',
    warning_signs: [],
    allergies: '',
    no_allergies: false,
    medicines: '',
    conditions: '',
  });
  const [last, setLast] = useState(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    let shown = true;
    api
      .lastDeskVisit(row.id)
      .then((found) => shown && setLast(found.last))
      .catch((err) => shown && setProblem(err.message || 'Could not load the last visit.'));
    return () => {
      shown = false;
    };
  }, [row.id]);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const signs = [
    ...WARNING_SIGNS,
    ...PREGNANCY_SIGNS.filter((s) => s.stages.includes(form.pregnancy_status)),
  ];
  const changePregnancy = (e) => {
    const stage = e.target.value;
    const hidden = PREGNANCY_SIGNS.filter((s) => !s.stages.includes(stage)).map((s) => s.value);
    setForm({
      ...form,
      pregnancy_status: stage,
      warning_signs: form.warning_signs.filter((sign) => !hidden.includes(sign)),
    });
  };
  const toggleSign = (sign) =>
    setForm({
      ...form,
      warning_signs: form.warning_signs.includes(sign)
        ? form.warning_signs.filter((s) => s !== sign)
        : [...form.warning_signs, sign],
    });
  // The server checks again with the same rules. This only shows it while the doctor types.
  const urgent = checkSafetyLocal(form).flags;

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem('');
    try {
      const started = await api.startDeskVisit(row.id, {
        ...form,
        age_years: Number(form.age_years),
        duration_days: Number(form.duration_days),
        main_concern: form.main_concern.trim(),
        pregnancy_status: form.pregnancy_status || null,
        allergies: form.no_allergies ? '' : form.allergies.trim(),
        medicines: form.medicines.trim(),
        conditions: form.conditions.trim(),
      });
      if (started.escalate) showToast('Urgent warning signs were found. This visit is marked urgent.', 'danger');
      window.scrollTo(0, 0);
      onStarted(started.intake_id);
    } catch (err) {
      setProblem(err.message || 'Could not start the visit.');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Visit of {row.patient}</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          This patient has no account, so ask these questions together. Then you can write a
          prescription or order tests, and print them.
        </p>
      </div>
      <div className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field id="visit_concern" label="What is wrong?" wide>
            <textarea id="visit_concern" className={AREA} required minLength={3} maxLength={1000} value={form.main_concern} onChange={set('main_concern')} />
          </Field>
          <Field id="visit_age" label="Age (years)" last={last && `${last.age_years}, on ${dayLabel(last.day)}`}>
            <input id="visit_age" type="number" className={FIELD} required min={0} max={120} value={form.age_years} onChange={set('age_years')} />
          </Field>
          <Field id="visit_days" label="For how many days?">
            <input id="visit_days" type="number" className={FIELD} required min={0} max={3650} value={form.duration_days} onChange={set('duration_days')} />
          </Field>
          <Field id="visit_pregnancy" label="Pregnant, or gave birth recently?">
            <select id="visit_pregnancy" className={FIELD} value={form.pregnancy_status} onChange={changePregnancy}>
              {PREGNANCY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.value ? o.label : 'Not answered'}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[12.5px] font-medium text-ink">Warning signs: tick what the patient has</legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {signs.map((sign) => {
              const checked = form.warning_signs.includes(sign.value);
              return (
                <label
                  key={sign.value}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] transition ${
                    checked
                      ? 'border-danger-line bg-danger-soft font-medium text-danger'
                      : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <input type="checkbox" checked={checked} onChange={() => toggleSign(sign.value)} className="h-4 w-4 accent-[var(--danger)]" />
                  <span>{sign.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {urgent.length > 0 && (
          <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger">
            <strong className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Urgent: {urgent.map((sign) => WARNING_LABEL[sign] || sign).join(', ')}
            </strong>
            <p className="mt-1">
              Look after the patient first. If they need the emergency department, call 112. You can
              fill in the rest later.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field id="visit_allergies" label="Allergies: ask every time" wide last={last && (last.allergies || 'none known')}>
            <input
              id="visit_allergies"
              className={FIELD}
              required={!form.no_allergies}
              disabled={form.no_allergies}
              maxLength={200}
              value={form.no_allergies ? '' : form.allergies}
              onChange={set('allergies')}
              placeholder="e.g. penicillin"
            />
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={form.no_allergies}
                onChange={(e) => setForm({ ...form, no_allergies: e.target.checked })}
              />
              I asked. The patient has no known allergies.
            </label>
          </Field>
          <Field id="visit_medicines" label="Medicines the patient takes now (one on each line)" wide last={last?.medicines}>
            <textarea id="visit_medicines" className={AREA} maxLength={500} value={form.medicines} onChange={set('medicines')} placeholder="e.g. Metformin 500 mg" />
          </Field>
          <Field id="visit_conditions" label="Long-term illnesses" wide last={last?.conditions}>
            <textarea id="visit_conditions" className={AREA} maxLength={500} value={form.conditions} onChange={set('conditions')} placeholder="e.g. diabetes, asthma" />
          </Field>
        </div>

        {problem && (
          <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
            {problem}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <RollButton type="button" className={BUTTON} onClick={onClose}>
            Go back
          </RollButton>
          <RollButton
            type="submit"
            disabled={saving}
            className="h-10 cursor-pointer rounded-lg bg-action px-5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save and open the visit'}
          </RollButton>
        </div>
      </div>
    </form>
  );
}
