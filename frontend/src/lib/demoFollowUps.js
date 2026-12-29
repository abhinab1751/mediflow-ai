// The follow-up agent in demo mode. It follows the same rules as agents/follow_up/agent.py and
// backend/app/services/follow_up_service.py.
import { addDays } from './appointments.js';
import { demoAppointments } from './demoAppointments.js';
import { demoPrescriptions } from './demoPrescriptions.js';
import { demoReception } from './demoReception.js';
import { todayText } from './profile.js';

const KEY = 'mediflow_demo_follow_up_calls_v1';
const ME = 'doc-1'; // the demo clinician signs every prescription in demo mode
const OFFER_BEFORE = 7;
const CALL_BEFORE = 3;
const ENDS_AFTER = 30;
const MOST_TIMES = 3;

function calledIds() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

const later = (a, b) => (a > b ? a : b);
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function plan(asked, days, hasAccount) {
  const due = addDays(asked, days);
  const offer = later(asked, addDays(due, -OFFER_BEFORE));
  const call = hasAccount ? later(addDays(offer, 1), addDays(due, -CALL_BEFORE)) : offer;
  return { due_day: due, offer_day: offer, call_day: call, last_day: addDays(due, ENDS_AFTER) };
}

function chooseTimes(freeDays, dueDay, usual, busy) {
  const far = (t) => Math.abs(minutes(t.time) - minutes(usual));
  return freeDays
    .filter(({ day, times }) => day >= dueDay && times.length && !busy.includes(day))
    .slice(0, MOST_TIMES)
    .map(({ day, times }) => ({ ...times.reduce((a, b) => (far(b) < far(a) ? b : a)), day }));
}

/** The open follow-up of one patient, or null. deskId is null for the demo patient. */
function openFor(deskId, allIntakes) {
  const intakes = allIntakes.filter((i) => (i.desk_id || null) === deskId);
  const page = demoPrescriptions.mine(deskId).find((p) => !p.cancelled && p.follow_up_days);
  const doctor = demoAppointments.doctors(false).find((d) => d.doctor_id === ME);
  if (!page || !doctor) return null;
  const mine = deskId ? demoAppointments.ofDeskPatient(deskId, intakes) : demoAppointments.mine(intakes);
  const after = mine.filter(
    (row) => row.doctor === doctor.name && row.day > page.signed_day && !['cancelled', 'expired'].includes(row.status),
  );
  const seenAgain = intakes.some(
    (i) => i.id !== page.intake_id && i.submitted_at > page.signed_at && ['with_doctor', 'done'].includes(i.visit?.status),
  );
  const dates = plan(page.signed_day, page.follow_up_days, !deskId);
  const today = todayText();
  if (seenAgain || after.some((row) => row.status !== 'no_show') || today > dates.last_day || today < dates.offer_day) {
    return null;
  }
  const online = demoAppointments.doctors().find((d) => d.doctor_id === ME);
  const busy = mine.filter((row) => ['requested', 'booked'].includes(row.status)).map((row) => row.day);
  const freeDays = online?.days || [];
  return {
    id: page.id,
    desk_id: deskId,
    doctor_id: ME,
    doctor: page.doctor.full_name,
    days: page.follow_up_days,
    asked_day: page.signed_day,
    ...dates,
    reason: `Follow-up visit, ${page.follow_up_days} days after ${page.signed_day}`,
    needs_answer: true,
    times: chooseTimes(freeDays, dates.due_day, page.signed_time, busy),
    missed: after.length > 0,
    toCall: today >= dates.call_day || !chooseTimes(freeDays, dates.due_day, page.signed_time, []).length,
    called: calledIds().includes(page.id),
  };
}

export const demoFollowUps = {
  mine: (consent, intakes) => (consent ? [openFor(null, intakes)].filter(Boolean) : []),

  /** For the page "What's stuck": offered, and too early for a call. */
  offered: (consent, intakes) =>
    demoFollowUps.mine(consent, intakes).filter((row) => !row.toCall && !row.called),

  /** For reception. */
  toCall: (isShown, intakes) =>
    [null, ...demoReception.deskIds()]
      .filter(isShown)
      .map((deskId) => openFor(deskId, intakes))
      .filter((row) => row && row.toCall && !row.called && !row.missed)
      .map(({ id, desk_id, doctor, doctor_id, due_day }) => ({
        kind: 'follow_up', id, day: due_day, time: null, doctor, doctor_id, desk_id,
      })),

  called(id) {
    localStorage.setItem(KEY, JSON.stringify([...calledIds(), id]));
    return { id };
  },
};
