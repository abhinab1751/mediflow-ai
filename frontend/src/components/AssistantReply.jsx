import React, { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { timeLabel } from '../lib/appointments.js';
import { dayText, listDay, say, urgentText } from '../lib/patientText.js';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';
const PART = 'flex flex-col items-start gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0';

function Done({ children }) {
  return (
    <p role="status" className="flex items-start gap-2 font-medium">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Runs one change and keeps the button from being pressed twice. */
function useChange(onChanged) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work) => {
    setBusy(true);
    try {
      await work();
      onChanged();
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
    }
    setBusy(false);
  };
  return [busy, run];
}

/** One coming appointment, with free times. Nothing changes until the patient presses Yes. */
function VisitOffer({ offer, lang, onChanged }) {
  const t = (key, values) => say(lang, key, values);
  const [busy, run] = useChange(onChanged);
  const [picked, setPicked] = useState(null); // a free time, or 'cancel'
  const [done, setDone] = useState(null);
  const when = (at) => ({ day: dayText(lang, at.day), time: timeLabel(at.time) });

  if (done) return <Done>{done}</Done>;
  if (picked) {
    const cancelling = picked === 'cancel';
    const change = () =>
      run(async () => {
        try {
          if (cancelling) {
            await api.cancelAppointment(offer.id);
            setDone(t('ask_cancelled', { doctor: offer.doctor }));
          } else {
            const row = await api.moveAppointment(offer.id, picked.starts_at);
            const key = row.status === 'requested' ? 'ask_moved_wait' : 'ask_moved';
            setDone(t(key, { doctor: row.doctor, ...when(row) }));
          }
        } catch (err) {
          setPicked(null);
          throw err;
        }
      });
    return (
      <div className={PART}>
        <p className="font-medium">
          {offer.doctor}: {cancelling ? t('ask_cancel_sure') : t('ask_move', when(picked))}
        </p>
        {!cancelling && offer.needs_answer && <p className="text-warn">{t('ask_move_wait')}</p>}
        <div className="flex flex-wrap gap-2">
          <RollButton type="button" className={cancelling ? `${BUTTON} text-danger` : MAIN_BUTTON} disabled={busy} onClick={change}>
            {t(cancelling ? 'ask_yes_cancel' : 'ask_yes_move')}
          </RollButton>
          <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => setPicked(null)}>
            {t('ask_back')}
          </RollButton>
        </div>
      </div>
    );
  }
  return (
    <div className={PART}>
      <p>{t(offer.status === 'requested' ? 'visit_requested' : 'visit', { doctor: offer.doctor, ...when(offer) })}</p>
      {offer.times.length ? (
        <>
          <p className="font-medium">{t(offer.as_asked ? 'ask_times' : 'ask_other_times')}</p>
          <div className="flex flex-wrap gap-2">
            {offer.times.map((at) => (
              <RollButton key={at.starts_at} type="button" className={BUTTON} onClick={() => setPicked(at)}>
                {listDay(lang, at.day)}, {timeLabel(at.time)}
              </RollButton>
            ))}
          </div>
          <p className="text-[12.5px] text-ink-secondary">{t('ask_more')}</p>
        </>
      ) : (
        <p>{t('ask_no_times')}</p>
      )}
      <button type="button" className="cursor-pointer text-[13px] font-medium underline" onClick={() => setPicked('cancel')}>
        {t('ask_cancel')}
      </button>
    </div>
  );
}

function TestOffer({ order, days, emailsOn, lang, onChanged }) {
  const t = (key, values) => say(lang, key, values);
  const [busy, run] = useChange(onChanged);
  const [chosen, setChosen] = useState(order.remind_day);
  const choose = (day) =>
    run(async () => {
      await api.remindMeAboutTest(order.id, day);
      setChosen(day);
    });
  return (
    <div className={PART}>
      <p className="break-words">
        {t('ask_test_due', { tests: order.tests.join(', '), day: dayText(lang, order.due_day) })}
      </p>
      <p className="font-medium">{t('ask_remind')}</p>
      <div className="flex flex-wrap gap-2">
        {days.map((day) => (
          <RollButton
            key={day}
            type="button"
            aria-pressed={day === chosen}
            disabled={busy}
            className={`${BUTTON} ${day === chosen ? 'border-ink' : ''}`}
            onClick={() => choose(day)}
          >
            {listDay(lang, day)}
          </RollButton>
        ))}
      </div>
      {chosen && days.includes(chosen) && (
        <>
          <Done>{t('ask_remind_set', { day: dayText(lang, chosen) })}</Done>
          {!emailsOn && <p className="text-warn">{t('ask_emails_off')}</p>}
        </>
      )}
      {(order.late || chosen > order.due_day) && <p>{t('ask_remind_late')}</p>}
    </div>
  );
}

/** What the assistant answers. Every sentence is a fixed one: the AI writes none of them. */
export function AssistantReply({ text, reply, lang, onOpen, onSendForm, onTopic, onChanged }) {
  const t = (key, values) => say(lang, key, values);
  if (reply.urgent) {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-danger">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="flex min-w-0 flex-col items-start gap-3">
          <p className="font-medium">{urgentText(lang, reply.message) || reply.message}</p>
          {reply.sent && <p>{t('ask_sent_urgent')}</p>}
          <RollButton type="button" className={BUTTON} onClick={() => onSendForm(text)}>
            {t('ask_form')}
          </RollButton>
        </div>
      </div>
    );
  }
  const unclear = !reply.sent && !reply.visits && !reply.tests;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-subtle px-4 py-3.5 text-ink">
      {reply.sent && (
        <div className={PART}>
          {reply.message && (
            <p role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-3.5 py-2.5 font-medium text-warn">
              {t('ask_not_run')}
            </p>
          )}
          <p>{t('ask_sent')}</p>
        </div>
      )}
      {reply.visits?.map((offer) => (
        <VisitOffer key={offer.id} offer={offer} lang={lang} onChanged={onChanged} />
      ))}
      {reply.visits?.length === 0 && (
        <div className={PART}>
          <p>{t('ask_no_visit')}</p>
          <RollButton type="button" className={BUTTON} onClick={() => onOpen('appointments')}>
            {t('ask_open_visits')}
          </RollButton>
        </div>
      )}
      {reply.tests?.orders.map((order) => (
        <TestOffer key={order.id} order={order} days={reply.tests.days} emailsOn={reply.tests.emails_on} lang={lang} onChanged={onChanged} />
      ))}
      {reply.tests && (
        <div className={PART}>
          {!reply.tests.orders.length && <p>{t('ask_no_test')}</p>}
          <RollButton type="button" className={BUTTON} onClick={() => onOpen('tests')}>
            {t('open_tests')}
          </RollButton>
        </div>
      )}
      {unclear && (
        <div className={PART}>
          <p>{t('ask_unclear')}</p>
          <div className="flex flex-wrap gap-2">
            {[['health', 'ask_to_doctor'], ['visit', 'ask_visit'], ['test', 'ask_test']].map(([topic, key]) => (
              <RollButton key={topic} type="button" className={BUTTON} onClick={() => onTopic(topic)}>
                {t(key)}
              </RollButton>
            ))}
          </div>
          <p>{t('ask_unclear_health')}</p>
        </div>
      )}
    </div>
  );
}
