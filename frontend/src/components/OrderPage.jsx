import React, { useState } from 'react';
import { Bell, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel } from '../lib/appointments.js';
import { MAX_REMINDER, reminderDraft } from '../lib/reminders.js';
import { useToast } from '../context/ToastContext.jsx';
import { LanguagePicker } from './LanguagePicker.jsx';
import { TestOrderSheet } from './TestOrderSheet.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';

/** One sent order on the doctor's side: its results, closing it, or cancelling it. */
export function OrderPage({ order, mine, onClose, onChanged, onOpenReport }) {
  const { showToast } = useToast();
  const [reason, setReason] = useState(null); // null: not cancelling
  const [reminder, setReminder] = useState(null); // null: not writing one
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState('en');
  const phone = order.desk_phone; // only for a patient without an account, who gets it on paper

  const remind = async () => {
    setBusy(true);
    try {
      onChanged(await api.remindAboutTests(order.id, reminder.trim().replace(/\s+/g, ' ')));
      showToast('Reminder sent. The patient sees it on their page, and an email tells them to look.');
      setReminder(null);
    } catch (err) {
      showToast(err.message || 'Could not send the reminder.', 'danger');
    }
    setBusy(false);
  };

  const step = async (name) => {
    setBusy(true);
    try {
      onChanged(await api.stepTestOrder(order.id, name, (reason || '').trim()));
      showToast(
        {
          complete: 'Marked as complete.',
          reopen: 'Open again.',
          cancel: phone ? `Cancelled. Please call the patient on ${phone}.` : 'Cancelled. The patient can see this.',
        }[name],
      );
      setReason(null);
    } catch (err) {
      showToast(err.message || 'Could not update this order.', 'danger');
    }
    setBusy(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <RollButton type="button" className={BUTTON} onClick={onClose}>
          Close
        </RollButton>
        <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          Print
        </RollButton>
        {mine && order.status === 'complete' && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => step('reopen')}>
            Open it again
          </RollButton>
        )}
        {mine && order.results.length > 0 && ['result_in', 'result_seen'].includes(order.status) && (
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => step('complete')}>
            All results are in, mark as complete
          </RollButton>
        )}
        {mine && order.status === 'ordered' && reason === null && (
          <>
            {!phone && reminder === null && (
              <RollButton type="button" className={BUTTON} onClick={() => setReminder(reminderDraft(order))}>
                <Bell className="h-3.5 w-3.5" />
                Remind the patient
              </RollButton>
            )}
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => step('complete')}>
              {phone ? 'Mark as complete' : 'Close without a result'}
            </RollButton>
            <RollButton type="button" className={BUTTON} onClick={() => setReason('')}>
              Cancel this order
            </RollButton>
          </>
        )}
      </div>
      {phone && order.status === 'ordered' && (
        <div className="flex flex-col gap-3 rounded-xl border border-line-strong bg-elevated px-4 py-3.5 print:hidden">
          <p className="text-[13.5px] font-medium text-ink">
            Print this page and give it to the patient. They have no account, so ask them to bring the
            result on paper. To remind them, call {phone}.
          </p>
          <LanguagePicker lang={lang} onPick={setLang} label="Print it in" />
        </div>
      )}
      {reminder !== null && order.status === 'ordered' && (
        <div className="flex flex-col gap-3 rounded-xl border border-line-strong bg-elevated px-4 py-3.5 print:hidden">
          <label htmlFor="order_reminder" className="text-[13px] font-medium text-ink">
            Check this reminder, and change it if you like. The patient reads it on their page. An
            email only tells them to look there.
          </label>
          <textarea
            id="order_reminder"
            maxLength={MAX_REMINDER}
            value={reminder}
            onChange={(e) => setReminder(e.target.value)}
            className="min-h-[88px] w-full rounded-lg border border-line bg-surface p-3 text-[13.5px] text-ink outline-none focus:border-ink"
          />
          <div className="flex gap-2">
            <RollButton type="button" className={BUTTON} onClick={() => setReminder(null)}>
              Not now
            </RollButton>
            <RollButton
              type="button"
              disabled={busy || reminder.trim().length < 5}
              onClick={remind}
              className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            >
              Send this reminder
            </RollButton>
          </div>
        </div>
      )}
      {order.status === 'ordered' && order.reminder && (
        <p className="break-words text-[13px] text-ink-secondary print:hidden">
          Reminder sent {dayLabel(order.reminded_day)}: “{order.reminder}”
        </p>
      )}
      {reason !== null && (
        <div className="flex flex-col gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 print:hidden">
          <label htmlFor="order_cancel_reason" className="text-[13px] font-medium text-danger">
            {phone
              ? `Why? This patient has no account and will not see this, so call them on ${phone}.`
              : 'Why? The patient will read this.'}
          </label>
          <input
            id="order_cancel_reason"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none focus:border-ink"
          />
          <div className="flex gap-2">
            <RollButton type="button" className={BUTTON} onClick={() => setReason(null)}>
              Keep it
            </RollButton>
            <RollButton
              type="button"
              className={`${BUTTON} text-danger`}
              disabled={busy || reason.trim().length < 3}
              onClick={() => step('cancel')}
            >
              Yes, cancel it
            </RollButton>
          </div>
        </div>
      )}
      {order.results.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated print:hidden">
          <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
            Results from the patient
          </h2>
          {order.results.map((result) => (
            <button
              key={result.report_id}
              type="button"
              onClick={() => onOpenReport(result.report_id)}
              className="flex w-full cursor-pointer flex-wrap justify-between gap-3 border-b border-line px-6 py-3.5 text-left text-[13.5px] transition last:border-b-0 hover:bg-hover"
            >
              <span className="min-w-0 break-words font-medium text-ink">
                {result.title}
                {result.urgent && <span className="text-danger"> · Urgent wording</span>}
              </span>
              <span className={result.status === 'submitted_for_review' ? 'font-medium text-danger' : 'text-ink-secondary'}>
                {{ submitted_for_review: 'Read it', reviewed: 'Read', needs_clarification: 'You asked a question' }[result.status]}
              </span>
            </button>
          ))}
        </section>
      )}
      <TestOrderSheet order={order} lang={lang} />
    </>
  );
}
