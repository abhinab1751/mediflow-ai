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
