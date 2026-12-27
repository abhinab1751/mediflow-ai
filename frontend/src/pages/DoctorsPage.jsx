import React from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { DoctorCard } from '../components/DoctorCard.jsx';
import { PageTitle, PublicLayout, ServerNotice } from '../components/PublicLayout.jsx';
import { findDepartment } from '../lib/departments.js';
import { useDoctors } from '../lib/useDoctors.js';

/** All doctors, or the doctors of the department in the address. */
export function DoctorsPage() {
  const { department: key } = useParams();
  const { doctors, failed, load } = useDoctors();
  const department = findDepartment(key);
  if (key && !department) return <Navigate to="/departments" replace />;

  const shown = doctors?.filter((d) => !department || d.department === key);
  return (
    <PublicLayout title={department?.name || 'Doctors'}>
      {department && (
        <Link
          to="/departments"
          className="mb-5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-secondary hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          All departments
        </Link>
      )}
      <PageTitle
        about={
          department
            ? `${department.about}. Very unwell right now? Do not book, call 112.`
            : 'Everyone who takes online bookings, with the languages they speak and the days they work.'
        }
      >
        {department?.name || 'Our doctors'}
      </PageTitle>
      {!shown ? (
        <ServerNotice failed={failed} onRetry={load} what="The doctors" />
      ) : shown.length ? (
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          {shown.map((doctor) => (
            <DoctorCard key={doctor.doctor_id} doctor={doctor} />
          ))}
        </div>
      ) : (
        <div className="mt-8 rounded-2xl border border-line bg-elevated p-6 text-[14px] text-ink">
          No doctor takes online bookings here yet.
          {department && (
            <>
              {' '}
              <Link to="/doctors" className="font-medium underline underline-offset-[3px]">
                See all doctors
              </Link>
            </>
          )}
        </div>
      )}
    </PublicLayout>
  );
}
