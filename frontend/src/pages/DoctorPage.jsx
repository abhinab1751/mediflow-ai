import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { DoctorPhoto, Fact, Languages, VideoVisits, WorkingDays } from '../components/DoctorCard.jsx';
import { PageTitle, PublicLayout, ServerNotice } from '../components/PublicLayout.jsx';
import { RollButton } from '../components/RollButton.jsx';
import { TimePicker, findTime } from '../components/TimePicker.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { ROLE_NAMES } from '../lib/auth.js';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { findDepartment, nextDay } from '../lib/departments.js';
import { pickedTime } from '../lib/pickedTime.js';
import { useDoctors } from '../lib/useDoctors.js';

function FreeTimes({ doctor }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [startsAt, setStartsAt] = useState(null);
  const time = findTime(doctor.days, startsAt);

  const book = () => {
    pickedTime.save(doctor.doctor_id, time.starts_at);
    navigate(session ? '/patient' : '/auth?role=patient');
  };
  return (
    <>
      <TimePicker days={doctor.days} startsAt={startsAt} onPick={setStartsAt} />
      {!nextDay(doctor) ? null : session && session.role !== 'patient' ? (
        <p className="mt-4 text-[13px] text-ink-secondary">
          You are signed in as {ROLE_NAMES[session.role]}. Only patients can book.
        </p>
      ) : (
        <>
          <RollButton
            type="button"
            disabled={!time}
            onClick={book}
            className="mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-action text-[14px] font-medium text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50"
          >
            {time ? `Book ${dayLabel(time.day)}, ${timeLabel(time.time)}` : 'Choose a time'}
          </RollButton>
          <p className="mt-3 text-[12.5px] leading-[1.55] text-ink-muted">
            {session ? 'Next, tell' : 'Next, sign in and tell'} the clinic what the visit is for. The
            time is not held until then.
          </p>
        </>
      )}
    </>
  );
}

export function DoctorPage() {
  const { id } = useParams();
  const { doctors, failed, load } = useDoctors();
  const doctor = doctors?.find((d) => d.doctor_id === id);
  const department = findDepartment(doctor?.department);
  return (
    <PublicLayout title={doctor?.name || 'Doctor'}>
      <Link
        to={department ? `/departments/${department.key}` : '/doctors'}
        className="mb-5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        {department?.name || 'All doctors'}
      </Link>
      {!doctors ? (
        <ServerNotice failed={failed} onRetry={load} what="The doctors" />
      ) : !doctor ? (
        <PageTitle about="This doctor does not take online bookings now. Please choose another one.">
          Doctor not found
        </PageTitle>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_380px]">
          <section className="flex flex-col gap-6 rounded-2xl border border-line bg-elevated p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-6">
              <DoctorPhoto doctor={doctor} className="h-32 w-32" />
              <div className="min-w-0 break-words">
                <PageTitle>{doctor.name}</PageTitle>
                <p className="mt-1.5 text-[16px] text-ink-secondary">{doctor.speciality}</p>
              </div>
            </div>
            {doctor.qualification && (
              <Fact label="Qualifications">
                <span className="text-[15px] text-ink">{doctor.qualification}</span>
              </Fact>
            )}
            {department && (
              <Fact label="Department">
                <span className="text-[15px] text-ink">{department.name}</span>
              </Fact>
            )}
            <Languages doctor={doctor} />
            <WorkingDays doctor={doctor} />
            <VideoVisits doctor={doctor} />
            <Fact label="Hours">
              <span className="text-[15px] text-ink">
                {timeLabel(doctor.start_time)} to {timeLabel(doctor.end_time)}
                {doctor.break_start &&
                  `, break ${timeLabel(doctor.break_start)} to ${timeLabel(doctor.break_end)}`}
              </span>
            </Fact>
          </section>
          <section className="rounded-2xl border border-line bg-elevated p-6">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Free times</h2>
            <FreeTimes doctor={doctor} />
          </section>
        </div>
      )}
    </PublicLayout>
  );
}
