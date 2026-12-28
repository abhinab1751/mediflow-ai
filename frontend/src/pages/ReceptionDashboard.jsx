import React, { useCallback, useEffect, useState } from 'react';
import { PageShell } from '../components/PageShell.jsx';
import { ReceptionBooking } from '../components/ReceptionBooking.jsx';
import { ReceptionDay } from '../components/ReceptionDay.jsx';
import { api } from '../lib/api.js';

const REFRESH_MS = 30000;
const TITLES = { book: 'New booking', day: 'Appointments' };

/** For the people at the desk. It shows names, phone numbers and times, and nothing medical. */
export function ReceptionDashboard() {
  const [tab, setTab] = useState('book');
  const [calls, setCalls] = useState(0); // patients to call: the clinic cancelled, or they missed something

  const count = useCallback(async () => {
    try {
      const { to_call, missed } = await api.receptionDay();
      setCalls(to_call.length + missed.length);
    } catch {
      // Keep the last number. The Appointments page itself says when it cannot load.
    }
  }, []);
  useEffect(() => {
    count();
    const timer = setInterval(count, REFRESH_MS);
    return () => clearInterval(timer);
  }, [count]);

  const open = (next) => {
    setTab(next);
    window.scrollTo(0, 0);
  };

  return (
    <PageShell
      menu={[
        {
          items: [
            { key: 'book', label: TITLES.book, icon: 'add', large: true },
            { key: 'day', label: TITLES.day, icon: 'calendar', count: calls, large: true },
          ],
        },
      ]}
      activeKey={tab}
      onNav={open}
      action={
        tab === 'book'
          ? { shortLabel: calls ? `To call ${calls}` : 'Today', onClick: () => open('day') }
          : { shortLabel: 'Book', onClick: () => open('book') }
      }
      title={TITLES[tab]}
    >
      {!api.isLive() && (
        <p className="rounded-[20px] border border-warn-line bg-warn-soft px-5 py-3.5 text-[15px] text-warn">
          Demo mode. The people and doctors are made up, and bookings are saved only in this browser.
        </p>
      )}
      {tab === 'book' ? <ReceptionBooking /> : <ReceptionDay onCalls={setCalls} />}
    </PageShell>
  );
}
