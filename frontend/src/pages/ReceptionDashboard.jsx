import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CalendarPlus } from 'lucide-react';
import { DashboardShell } from '../components/DashboardShell.jsx';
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

  return (
    <DashboardShell
      roleLabel="Reception"
      navItems={[
        { key: 'book', label: TITLES.book, icon: CalendarPlus },
        { key: 'day', label: TITLES.day, icon: CalendarDays, count: calls },
      ]}
      activeKey={tab}
      onNav={setTab}
      title={TITLES[tab]}
      hasProfile={false}
    >
      {!api.isLive() && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          Demo mode. The people and doctors are made up, and bookings are saved only in this browser.
        </p>
      )}
      {tab === 'book' ? <ReceptionBooking /> : <ReceptionDay onCalls={setCalls} />}
    </DashboardShell>
  );
}
