import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const REFRESH_MS = 30000;

/** Counts requests that need an answer, and booked patients whose form has not come in, for the menu and Today's patients. */
export function useBookedCounts() {
  const [counts, setCounts] = useState({ today: 0, later: 0, requests: 0 });
  const reload = useCallback(async () => {
    try {
      const { appointments, coming_up, requests } = await api.schedule();
      setCounts({
        requests: requests.length,
        today: appointments.filter((a) => a.status === 'booked').length,
        later: coming_up.reduce((sum, d) => sum + d.count, 0),
      });
    } catch {
      // Keep the last numbers. The Appointments page itself says when it cannot load.
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { ...counts, reload };
}
