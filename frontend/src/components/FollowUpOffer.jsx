import React, { useState } from 'react';
import { api } from '../lib/api.js';
import { timeLabel } from '../lib/appointments.js';
import { dayText, daysText, listDay, say } from '../lib/patientText.js';
import { pickedTime } from '../lib/pickedTime.js';
import { useToast } from '../context/ToastContext.jsx';
import { RollButton } from './RollButton.jsx';

const BUTTON =
  'min-h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'min-h-10.5 cursor-pointer rounded-full bg-action px-4.5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';

/** The doctor asked the patient to come back. Nothing is booked before the patient says yes. */
export function FollowUpOffer({ offer, lang, onBooked, onOtherTimes }) {
  const t = (key, values) => say(lang, key, values);
  const { showToast } = useToast();
  const [picked, setPicked] = useState(null);
  const [busy, setBusy] = useState(false);
  const asked = { day: picked && dayText(lang, picked.day), time: picked && timeLabel(picked.time) };

  const book = async () => {
    setBusy(true);
    try {
      const { doctor_id, reason } = offer;
      const reply = await api.bookAppointment({ doctor_id, reason, starts_at: picked.starts_at });
      if (!reply.booked) throw new Error(reply.message);
      showToast(t(reply.appointment.status === 'requested' ? 'back_asked' : 'back_booked', asked));
    } catch (err) {
      showToast(err.message || 'Could not book this time.', 'danger');
    }
    setPicked(null);
    await onBooked(); // also after a failure: someone else may have taken the time
    setBusy(false);
  };
  const otherTimes = () => {
    pickedTime.save(offer.doctor_id);
    onOtherTimes();
  };

  return (
    <>
      <p>{t('follow_up', { doctor: offer.doctor, days: daysText(lang, offer.days), day: dayText(lang, offer.asked_day) })}</p>
      {!offer.times.length && <p className="mt-1.5">{t('back_no_times')}</p>}
      {offer.times.length > 0 && !picked && (
        <>
          <p className="mt-1.5">{t('ask_times')}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {offer.times.map((time) => (
              <RollButton key={time.starts_at} type="button" className={BUTTON} disabled={busy} onClick={() => setPicked(time)}>
                {listDay(lang, time.day)}, {timeLabel(time.time)}
              </RollButton>
            ))}
            <button type="button" onClick={otherTimes} className="min-h-10.5 cursor-pointer px-2 font-medium text-ink underline underline-offset-[3px] hover:no-underline">
              {t('back_other')}
            </button>
          </div>
        </>
      )}
      {picked && (
        <>
          <p className="mt-1.5 font-semibold text-ink">{t('back_sure', { ...asked, doctor: offer.doctor })}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <RollButton type="button" className={MAIN_BUTTON} disabled={busy} onClick={book}>{t('back_yes')}</RollButton>
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={() => setPicked(null)}>{t('ask_back')}</RollButton>
          </div>
        </>
      )}
    </>
  );
}
