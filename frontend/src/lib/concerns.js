import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const REFRESH_MS = 15000;

/** Health messages from patients, kept fresh on every clinician page. */
export function useConcerns() {
  const [state, setState] = useState({ rows: null, failed: false });
  const reload = useCallback(async () => {
    try {
      setState({ rows: await api.listConcerns(), failed: false });
    } catch {
      setState((s) => ({ ...s, failed: true })); // an old list must not look up to date
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  const unread = (state.rows || []).filter((row) => !row.read_at);
  return { ...state, unread: unread.length, urgent: unread.filter((row) => row.urgent).length, reload };
}
