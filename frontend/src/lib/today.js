import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const REFRESH_MS = 15000;

/** Keeps the list fresh on every clinician page, so an urgent patient is noticed anywhere. */
export function useTodaysPatients() {
  const [patients, setPatients] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setPatients(await api.todaysPatients());
      setLoaded(true);
      setFailed(false);
    } catch {
      setFailed(true); // an old list must not look up to date
    }
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return { patients, loaded, failed, reload };
}

export function minutesBetween(from, to) {
  const end = to ? new Date(to).getTime() : Date.now();
  return Math.max(0, Math.floor((end - new Date(from).getTime()) / 60000));
}

export function waitText(minutes) {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Someone who sent the form early is not waiting until the booked time comes. */
export const notDueYet = (patient) => new Date(patient.waiting_since).getTime() > Date.now();

/** This doctor called the patient in. */
export const isMine = (patient) => patient.status === 'with_doctor' && patient.called_by_me;

/**
 * The parts of the page. big: whom this doctor sees now. When the room is empty it is the next
 * patient, but never before an urgent one, who has a card of their own.
 */
export function sortToday(patients) {
  const active = patients.filter((p) => p.status !== 'done');
  const here = active.filter(isMine);
  const urgent = active.filter((p) => p.urgent && p.status === 'waiting');
  const next = active.find((p) => p.status === 'waiting' && !p.urgent && !notDueYet(p));
  const big = here.length || urgent.length || !next ? here : [next];
  return {
    big,
    urgent,
    // Those with another doctor come last.
    others: ['waiting', 'with_doctor'].flatMap((status) =>
      active.filter((p) => p.status === status && !big.includes(p) && !urgent.includes(p)),
    ),
    done: patients.filter((p) => p.status === 'done'),
  };
}
