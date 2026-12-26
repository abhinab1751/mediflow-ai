import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const REFRESH_MS = 30000;

/** The doctor's own test orders, for the menu number and the Tests page. */
export function useTestOrders() {
  const [state, setState] = useState({ rows: null, failed: false });
  const reload = useCallback(async () => {
    try {
      setState({ rows: await api.doctorTestOrders(), failed: false });
    } catch {
      setState((s) => ({ ...s, failed: true }));
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  const toRead = (state.rows || []).filter((o) => o.status === 'result_in').length;
  return { ...state, toRead, reload };
}
