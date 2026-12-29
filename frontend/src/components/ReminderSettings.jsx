import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { EmptyState } from './EmptyState.jsx';

const KINDS = [
  ['appointments', 'Appointments and check-ups', 'The evening before. For a doctor, also 2 hours before. And when a doctor asked you to come back and nothing is booked yet.'],
  ['tests', 'Tests', 'The day before the last day, on the day, once if it has passed, and on a day you chose with the assistant.'],
  ['medicines', 'Medicines', 'Each time you should take a medicine that a doctor prescribed here.'],
];

/** Which reminder emails the patient wants. Every change is saved at once. */
export function ReminderSettings({ consentGranted }) {
  const { showToast } = useToast();
  const [settings, setSettings] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.reminderSettings().then(setSettings).catch(() => setFailed(true));
  }, []);

  const change = async (kind, on) => {
    setSaving(true);
    try {
      setSettings(await api.saveReminderSettings({ ...settings, [kind]: on }));
      showToast(on ? 'You will get these emails.' : 'You will not get these emails any more.');
    } catch (err) {
      showToast(err.message || 'Could not save this.', 'danger');
    }
    setSaving(false);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Reminder emails</h2>
        <p className="mt-0.5 text-[12.5px] text-ink-muted">
          They go to the email address you sign in with. To keep your health private, an email only says
          that you have a reminder. You read it here.
          {!api.isLive() && ' Demo mode sends no emails.'}
        </p>
      </div>
      {!consentGranted && (
        <p className="border-b border-line px-6 py-3 text-[13px] text-warn">
          Your consent is not active, so no reminder emails are sent.
        </p>
      )}
      {settings ? (
        <div className="flex flex-col gap-4 p-6">
          {KINDS.map(([kind, label, note]) => (
            <label key={kind} className="flex cursor-pointer items-start gap-3 text-[13.5px] text-ink">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={settings[kind]}
                disabled={saving}
                onChange={(e) => change(kind, e.target.checked)}
              />
              <span>
                <span className="font-medium">{label}</span>
                <span className="block text-[12.5px] text-ink-secondary">{note}</span>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <EmptyState loaded={false} failed={failed} />
      )}
    </section>
  );
}
