import React, { useState } from 'react';
import { AdminDoctors } from '../components/AdminDoctors.jsx';
import { AdminPrices } from '../components/AdminPrices.jsx';
import { AdminReception } from '../components/AdminReception.jsx';
import { PageShell } from '../components/PageShell.jsx';

const PAGES = [
  { key: 'doctors', label: 'Doctors', icon: 'general', large: true },
  { key: 'reception', label: 'Reception', icon: 'bell', large: true },
  { key: 'prices', label: 'Check-up prices', icon: 'rupee', large: true },
];

/** For the clinic's admin. It shows nothing about patients. */
export function AdminDashboard() {
  const [tab, setTab] = useState('doctors');
  return (
    <PageShell
      menu={[{ items: PAGES }]}
      activeKey={tab}
      onNav={(next) => {
        setTab(next);
        window.scrollTo(0, 0);
      }}
      title={PAGES.find((page) => page.key === tab).label}
    >
      {tab === 'doctors' && <AdminDoctors />}
      {tab === 'reception' && <AdminReception />}
      {tab === 'prices' && <AdminPrices />}
    </PageShell>
  );
}
