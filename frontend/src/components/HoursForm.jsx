import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { WEEKDAYS } from '../lib/appointments.js';
import { DEPARTMENTS } from '../lib/departments.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const EMPTY = {
  display_name: '',
  speciality: '',
  department: '',
  weekdays: [0, 1, 2, 3, 4, 5],
  start_time: '10:00',
  end_time: '17:00',
  break_start: '13:00',
  break_end: '14:00',
  slot_minutes: 15,
  accepting: true,
  auto_confirm: false,
  video: false,
};

function Field({ label, id, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[12.5px] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

/** The doctor's name, working days and times. Patients can book only inside these. */
export function HoursForm({ hours, onSaved, onClose }) {
  const { showToast } = useToast();
  const [form, setForm] = useState({
    ...EMPTY,
    ...hours,
    ...(hours && { break_start: hours.break_start || '', break_end: hours.break_end || '' }),
  });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (hours) return;
    // The first time, start with the name and speciality of the doctor's profile.
    api.myDetails().then((details) => {
      if (!details) return;
      setForm((f) => ({
        ...f,
        display_name: f.display_name || details.full_name,
        speciality: f.speciality || details.speciality,
      }));
    }).catch(() => {});
  }, [hours]);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const toggleDay = (n) =>
    setForm({
      ...form,
      weekdays: form.weekdays.includes(n)
        ? form.weekdays.filter((d) => d !== n)
        : [...form.weekdays, n].sort(),
    });

  const problem = !form.weekdays.length
    ? 'Choose at least one day.'
    : form.start_time >= form.end_time
      ? 'The end time must be after the start time.'
      : Boolean(form.break_start) !== Boolean(form.break_end)
        ? 'Give both the start and the end of the break, or clear both.'
        : form.break_start &&
            !(form.start_time <= form.break_start &&
              form.break_start < form.break_end &&
              form.break_end <= form.end_time)
          ? 'The break must be inside your hours.'
          : '';

  const submit = async (e) => {
    e.preventDefault();
    if (problem || saving) return;
    setSaving(true);
    try {
      await api.saveHours({
        ...form,
        slot_minutes: Number(form.slot_minutes),
        break_start: form.break_start || null,
        break_end: form.break_end || null,
      });
      showToast('Your hours are saved.');
      onSaved();
    } catch (err) {
      showToast(err.message || 'Could not save your hours.', 'danger');
      setSaving(false);
    }
  };

  const text = (id, label, props) => (
    <Field id={id} label={label}>
      <input id={id} className={FIELD} value={form[id]} onChange={set(id)} {...props} />
    </Field>
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Your hours</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          Patients see your name and can book only inside these times. Existing bookings do not change.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-5 p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text('display_name', 'Name shown to patients', {
            required: true, minLength: 2, maxLength: 80, placeholder: 'e.g. Dr A Sen',
          })}
          {text('speciality', 'Speciality', {
            required: true, minLength: 2, maxLength: 60, placeholder: 'e.g. General physician',
          })}
          <Field id="department" label="Department (patients choose this first)">
            <select id="department" required className={FIELD} value={form.department} onChange={set('department')}>
              <option value="">Choose one</option>
              {DEPARTMENTS.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-medium text-ink">Working days</span>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((label, n) => (
              <button
                key={label}
                type="button"
                aria-pressed={form.weekdays.includes(n)}
                onClick={() => toggleDay(n)}
                className={`w-14 cursor-pointer rounded-lg border py-2 text-[13px] font-medium transition ${
                  form.weekdays.includes(n)
                    ? 'border-ink bg-active text-ink'
                    : 'border-line bg-canvas text-ink-secondary hover:border-line-strong'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {text('start_time', 'Start', { type: 'time', required: true })}
          {text('end_time', 'End', { type: 'time', required: true })}
          {text('break_start', 'Break from', { type: 'time' })}
          {text('break_end', 'Break to', { type: 'time' })}
          <Field id="slot_minutes" label="Per patient">
            <select id="slot_minutes" className={FIELD} value={form.slot_minutes} onChange={set('slot_minutes')}>
              {[5, 10, 15, 20, 30, 45, 60].map((n) => (
                <option key={n} value={n}>
                  {n} min
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
          <input
            type="checkbox"
            checked={form.accepting}
            onChange={(e) => setForm({ ...form, accepting: e.target.checked })}
            className="h-4 w-4"
          />
          Patients can book me online
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
          <input
            type="checkbox"
            checked={form.auto_confirm}
            onChange={(e) => setForm({ ...form, auto_confirm: e.target.checked })}
            className="h-4 w-4"
          />
          Accept every new online booking automatically, without asking me
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
          <input
            type="checkbox"
            checked={form.video}
            onChange={(e) => setForm({ ...form, video: e.target.checked })}
            className="h-4 w-4"
          />
          Patients can choose a video visit instead of coming to the clinic
        </label>
        <p className="text-[12.5px] text-ink-muted">
          Reception can book any free time for a patient. You do not need to accept those bookings.
        </p>
        {problem && <p className="text-[12.5px] font-medium text-danger">{problem}</p>}
        <div className="flex gap-2">
          <RollButton
            type="submit"
            disabled={saving || Boolean(problem)}
            className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
          >
            Save hours
          </RollButton>
          {hours && (
            <RollButton
              type="button"
              onClick={onClose}
              className="h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover"
            >
              Close
            </RollButton>
          )}
        </div>
      </form>
    </section>
  );
}
