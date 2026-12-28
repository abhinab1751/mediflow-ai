import React, { useState } from 'react';
import { ConciergeBell, IndianRupee, Stethoscope } from 'lucide-react';
import { AdminDoctors } from '../components/AdminDoctors.jsx';
import { AdminPrices } from '../components/AdminPrices.jsx';
import { AdminReception } from '../components/AdminReception.jsx';
import { DashboardShell } from '../components/DashboardShell.jsx';

const PAGES = [
  { key: 'doctors', label: 'Doctors', icon: Stethoscope },
  { key: 'reception', label: 'Reception', icon: ConciergeBell },
  { key: 'prices', label: 'Check-up prices', icon: IndianRupee },
];

/** For the clinic's admin. It shows nothing about patients. */
export function AdminDashboard() {
  const [tab, setTab] = useState('doctors');
  return (
    <DashboardShell
      roleLabel="Admin"
      navItems={PAGES}
      activeKey={tab}
      onNav={setTab}
      title={PAGES.find((page) => page.key === tab).label}
      hasProfile={false}
    >
      {tab === 'doctors' && <AdminDoctors />}
      {tab === 'reception' && <AdminReception />}
      {tab === 'prices' && <AdminPrices />}
    </DashboardShell>
  );
}
