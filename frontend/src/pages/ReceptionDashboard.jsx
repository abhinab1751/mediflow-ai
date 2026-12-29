import React, { useCallback, useEffect, useState } from 'react';
import { BedBoard } from '../components/BedBoard.jsx';
import { PageShell } from '../components/PageShell.jsx';
import { ReceptionBooking } from '../components/ReceptionBooking.jsx';
import { ReceptionDay } from '../components/ReceptionDay.jsx';
import { StuckPanel } from '../components/StuckPanel.jsx';
import { api } from '../lib/api.js';
import { useStuck } from '../lib/stuck.js';

const REFRESH_MS = 30000;
const TITLES = { book: 'New booking', day: 'Appointments', stuck: "What's stuck", beds: 'Beds' };

/** For the people at the desk. It shows names, phone numbers and times, and nothing medical. */
export function ReceptionDashboard() {
  const [tab, setTab] = useState('book');
  const [calls, setCalls] = useState(0); // patients to call: the clinic cancelled, or they missed something

  const [booking, setBooking] = useState(null); // the follow-up that is being booked
  const stuck = useStuck();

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

  const open = (next, followUp = null) => {
    setBooking(followUp);
    setTab(next);
    if (next === 'stuck') stuck.reload();
    window.scrollTo(0, 0);
  };

  return (
    <PageShell
      menu={[
        {
          items: [
            { key: 'book', label: TITLES.book, icon: 'add', large: true },
            { key: 'day', label: TITLES.day, icon: 'calendar', count: calls, large: true },
            { key: 'stuck', label: TITLES.stuck, icon: 'checklist', count: stuck.mine, large: true },
            { key: 'beds', label: TITLES.beds, icon: 'bed', large: true },
          ],
        },
      ]}
      activeKey={tab}
      onNav={(next) => open(next)}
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
      {tab === 'book' && <ReceptionBooking key={booking?.id || 'new'} followUp={booking} />}
      {tab === 'day' && <ReceptionDay onCalls={setCalls} onBook={(row) => open('book', row)} />}
      {tab === 'stuck' && <StuckPanel stuck={stuck} onBook={(row) => open('book', row)} />}
      {tab === 'beds' && <BedBoard />}
    </PageShell>
  );
}
