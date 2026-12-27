import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { SEX } from '../lib/prescription.js';
import { READING_LANGUAGES, languageName } from '../lib/patientText.js';
import { BLOOD_GROUPS, profileForm, todayText } from '../lib/profile.js';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink disabled:opacity-50';
const AREA = `${FIELD} h-auto min-h-[72px] py-2.5`;

function Section({ title, note, children }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{title}</h2>
        {note && <p className="mt-0.5 text-[12.5px] text-ink-muted">{note}</p>}
      </div>
      <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">{children}</div>
    </section>
  );
}

function Field({ id, label, wide, children }) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <label htmlFor={id} className="text-[12.5px] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Who the patient is. The doctor sees it, and prescriptions are filled in from it. */
export function PatientProfile({ profile, name, lang, consentGranted, onSaved, onOpenConsent }) {
  const { showToast } = useToast();
  const [form, setForm] = useState(() => {
    const start = profileForm(profile);
    return { ...start, full_name: start.full_name || name || '', language: languageName(lang) };
  });
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const input = (field, extra = {}) => (
    <input id={field} className={FIELD} value={form[field]} onChange={set(field)} {...extra} />
  );

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const saved = await api.saveProfile(form);
      setForm(profileForm(saved));
      onSaved(saved);
      showToast('Your profile is saved.');
    } catch (err) {
      showToast(err.message || 'Could not save your profile.', 'danger');
    }
    setSaving(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="flex items-start gap-3 rounded-xl border border-line bg-subtle px-4 py-3 text-[13px] text-ink-secondary">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ink" />
        <div>
          <strong className="font-semibold text-ink">Test version: use made-up details only.</strong>{' '}
          The clinic&apos;s doctors can see this page while your consent is active. No AI reads it.
        </div>
      </div>
      {!consentGranted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          <span>To save your profile, first give your consent.</span>
          <RollButton
            type="button"
            onClick={onOpenConsent}
            className="h-8 cursor-pointer rounded-lg border border-line bg-elevated px-3 text-[12.5px] font-medium text-ink transition hover:bg-hover"
          >
            Open Privacy &amp; consent
          </RollButton>
        </div>
      )}

      <Section title="About you">
        <Field id="full_name" label="Full name">
          {input('full_name', { required: true, minLength: 2, maxLength: 80 })}
        </Field>
        <Field id="date_of_birth" label="Date of birth">
          {input('date_of_birth', { type: 'date', required: true, min: '1900-01-01', max: todayText() })}
        </Field>
        <Field id="sex" label="Sex">
          <select id="sex" required className={FIELD} value={form.sex} onChange={set('sex')}>
            <option value="">Choose…</option>
            {Object.entries(SEX).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="language" label="Language for your medicines, tests and reminders">
          <select id="language" className={FIELD} value={form.language} onChange={set('language')}>
            {READING_LANGUAGES.map((l) => (
              <option key={l.code} value={l.name}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="phone" label="Phone (optional)">
          {input('phone', { type: 'tel', maxLength: 20, pattern: '\\+?[0-9][0-9 \\(\\)\\-]{5,18}', title: 'Numbers only, such as +91 90000 00000' })}
        </Field>
        <Field id="address" label="Address (optional, printed on prescriptions)" wide>
          {input('address', { maxLength: 200 })}
        </Field>
      </Section>

      <Section title="Your health" note="The doctor still asks you about allergies before each prescription.">
        <Field id="allergies" label="Allergies" wide>
          {input('allergies', {
            maxLength: 200,
            disabled: form.no_allergies,
            placeholder: 'e.g. penicillin, peanuts',
          })}
          <span className="mt-1 flex items-center gap-2.5 text-[13px] text-ink">
            <input
              id="no_allergies"
              type="checkbox"
              className="h-4 w-4"
              checked={form.no_allergies}
              onChange={(e) =>
                setForm({ ...form, no_allergies: e.target.checked, allergies: e.target.checked ? '' : form.allergies })
              }
            />
            <label htmlFor="no_allergies">I have no allergies that I know of.</label>
          </span>
        </Field>
        <Field id="medicines" label="Medicines you take now (one on each line)" wide>
          <textarea id="medicines" className={AREA} maxLength={500} value={form.medicines} onChange={set('medicines')} placeholder="e.g. Metformin 500 mg" />
        </Field>
        <Field id="conditions" label="Long-term illnesses" wide>
          <textarea id="conditions" className={AREA} maxLength={500} value={form.conditions} onChange={set('conditions')} placeholder="e.g. diabetes, asthma" />
        </Field>
        <Field id="blood_group" label="Blood group">
          <select id="blood_group" className={FIELD} value={form.blood_group} onChange={set('blood_group')}>
            <option value="">I do not know</option>
            {BLOOD_GROUPS.map((group) => (
              <option key={group}>{group}</option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title="Emergency contact" note="Who should the clinic call if you are very unwell?">
        <Field id="emergency_name" label="Name">
          {input('emergency_name', { maxLength: 80 })}
        </Field>
        <Field id="emergency_relation" label="Who is this to you?">
          {input('emergency_relation', { maxLength: 40, placeholder: 'e.g. sister' })}
        </Field>
        <Field id="emergency_phone" label="Phone">
          {input('emergency_phone', { type: 'tel', maxLength: 20, pattern: '\\+?[0-9][0-9 \\(\\)\\-]{5,18}', title: 'Numbers only, such as +91 90000 00000' })}
        </Field>
      </Section>

      <div>
        <RollButton
          type="submit"
          disabled={saving || !consentGranted}
          className="h-10 cursor-pointer rounded-lg bg-action px-5 text-[13.5px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
        >
          Save profile
        </RollButton>
      </div>
    </form>
  );
}
