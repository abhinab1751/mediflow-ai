import React from 'react';
import { DepartmentCards } from '../components/DepartmentCards.jsx';
import { PageTitle, PublicLayout } from '../components/PublicLayout.jsx';
import { useDoctors } from '../lib/useDoctors.js';

export function DepartmentsPage() {
  const { doctors } = useDoctors(); // only for the counts, so a failure hides nothing else
  return (
    <PublicLayout title="Departments">
      <PageTitle about="Pick a department to see its doctors and their free times. Not sure? Start with General medicine.">
        Which department do you need?
      </PageTitle>
      <div className="mt-8">
        <DepartmentCards doctors={doctors} />
      </div>
    </PublicLayout>
  );
}
