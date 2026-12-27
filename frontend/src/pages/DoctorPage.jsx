import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { DoctorPhoto, Fact, Languages, WorkingDays } from '../components/DoctorCard.jsx';
import { DoctorsNotice, PageTitle, PublicLayout } from '../components/PublicLayout.jsx';
import { RollButton } from '../components/RollButton.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { findDepartment } from '../lib/departments.js';
import { pickedTime } from '../lib/pickedTime.js';
import { useDoctors } from '../lib/useDoctors.js';

const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';

function FreeTimes({ doctor }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [day, setDay] = useState(null);
  const [startsAt, setStartsAt] = useState(null);
  const openDays = doctor.days.filter((d) => d.times.length > 0);
  const shownDay = openDays.find((d) => d.day === day) || openDays[0];
  const time = shownDay?.times.find((t) => t.starts_at === startsAt);

  if (!shownDay) {
    return <p className="mt-3 text-[13.5px] text-ink-secondary">No free times in the next 14 days.</p>;
  }
  const book = () => {
    pickedTime.save(doctor.doctor_id, time.starts_at);
    navigate(session ? '/patient' : '/auth?role=patient');
  };
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Day">
        {openDays.map((d) => (
          <button
            key={d.day}
            type="button"
            aria-pressed={d === shownDay}
            onClick={() => {
              setDay(d.day);
              setStartsAt(null);
            }}
            className={`cursor-pointer rounded-lg border px-3 py-2 text-[13px] font-medium transition ${chosen(d === shownDay)}`}
          >
            {dayLabel(d.day)}
          </button>
        ))}
      </div>
      <div className="mt-4 grid max-h-[264px] grid-cols-3 gap-2 overflow-y-auto border-t border-line pt-4" role="group" aria-label="Time">
        {shownDay.times.map((t) => (
          <button
            key={t.starts_at}
            type="button"
            aria-pressed={t === time}
            onClick={() => setStartsAt(t.starts_at)}
            className={`cursor-pointer rounded-lg border py-2 text-[13px] font-medium tabular-nums transition ${chosen(t === time)}`}
          >
            {timeLabel(t.time)}
          </button>
        ))}
      </div>
      {session?.role === 'clinician' ? (
        <p className="mt-4 text-[13px] text-ink-secondary">
          You are signed in as a doctor. Only patients can book.
        </p>
      ) : (
        <>
          <RollButton
            type="button"
            disabled={!time}
            onClick={book}
            className="mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-action text-[14px] font-medium text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50"
          >
            {time ? `Book ${dayLabel(shownDay.day)}, ${timeLabel(time.time)}` : 'Choose a time'}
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
        <DoctorsNotice failed={failed} onRetry={load} />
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
