import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

/** The doctors for the open pages. doctors is null while loading. */
export function useDoctors() {
  const [doctors, setDoctors] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      setDoctors(await api.publicDoctors());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { doctors, failed, load };
}
