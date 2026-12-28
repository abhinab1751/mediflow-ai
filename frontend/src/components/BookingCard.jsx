import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { ROLE_NAMES } from '../lib/auth.js';
import { DEPARTMENTS, findDepartment, languageList, nextDay } from '../lib/departments.js';
import { pickedTime } from '../lib/pickedTime.js';
import { ClinicIcon } from './ClinicIcon.jsx';
import { ServerNotice } from './PublicLayout.jsx';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const DAYS = 4;
const TIMES = 6;
const CARD = 'shadow-device w-full rounded-3xl border border-line bg-elevated p-5 sm:p-7';

const chip = (on) =>
  `min-h-11 cursor-pointer rounded-xl border px-1.5 text-[14px] font-medium tabular-nums transition ${
    on
      ? 'border-action bg-active text-ink ring-1 ring-action'
      : 'border-line bg-elevated text-ink hover:bg-hover'
  }`;

function Choices({ label, className, children }) {
  return (
    <div className="mt-5">
      <div className="mb-2 text-[13.5px] text-ink-secondary">{label}</div>
      <div role="group" aria-label={label} className={`grid gap-2 ${className}`}>
        {children}
      </div>
    </div>
  );
}

/** The first free days of one doctor on the home page. All times are on the doctor's own page. */
export function BookingCard({ doctors, failed, onRetry }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const changeButton = useRef(null);
  const [changing, setChanging] = useState(false);
  const [picked, setPicked] = useState({}); // department, doctor, day and time: what the visitor pressed

  if (!doctors) {
    return failed ? (
      <ServerNotice failed onRetry={onRetry} what="The free times" />
    ) : (
      <div className={`${CARD} min-h-[440px]`}>
        <Loading rows={4} label="Loading free times…" />
      </div>
    );
  }

  const free = doctors.filter(nextDay);
  const departments = DEPARTMENTS.filter((d) => free.some((doctor) => doctor.department === d.key));
  const department = departments.find((d) => d.key === picked.department) || departments[0];
  // A doctor without a department can still be shown when nobody else is free.
  const choices = department ? free.filter((d) => d.department === department.key) : free;
  const doctor = choices.find((d) => d.doctor_id === picked.doctor) || choices[0];

  if (!doctor) {
    return (
      <div className={`${CARD} text-[15px] text-ink`}>
        No doctor has a free time online in the next 14 days. Please call the clinic.
      </div>
    );
  }

  const openDays = doctor.days.filter((d) => d.times.length > 0);
  const day = openDays.find((d) => d.day === picked.day) || openDays[0];
  const time = day.times.find((t) => t.starts_at === picked.time) || day.times[0];
  const languages = languageList(doctor.languages);

  const chooseDepartment = (key) => {
    setPicked({ department: key });
    setChanging(false);
    changeButton.current?.focus();
  };
  const book = () => {
    pickedTime.save(doctor.doctor_id, time.starts_at);
    navigate(session ? '/patient' : '/auth?role=patient');
  };

  return (
    <section aria-label="Book a visit" className={CARD}>
      <div className="flex items-center gap-4 border-b border-line pb-5">
        <ClinicIcon key={department?.key} name={department?.key} className="h-[52px] w-[52px]" />
        <div className="min-w-0 flex-1 break-words">
          <h2 className="text-[19px] font-semibold tracking-[-0.015em] text-ink">
            {department?.name || 'Book a visit'}
          </h2>
          <p className="text-[14.5px] leading-[1.45] text-ink-secondary">
            {doctor.name}
            {languages.length > 0 && `, speaks ${languages.join(', ')}`}
          </p>
        </div>
        {departments.length > 1 && (
          <button
            ref={changeButton}
            type="button"
            aria-expanded={changing}
            onClick={() => setChanging((open) => !open)}
            className="min-h-11 cursor-pointer px-1 text-[14.5px] font-semibold text-ink underline underline-offset-[3px] hover:no-underline"
          >
            {changing ? 'Close' : 'Change'}
          </button>
        )}
      </div>

      {changing ? (
        <Choices label="Department" className="grid-cols-1 sm:grid-cols-2">
          {departments.map(({ key, name }) => (
            <button
              key={key}
              type="button"
              aria-pressed={key === department.key}
              onClick={() => chooseDepartment(key)}
              className={`${chip(key === department.key)} flex items-center gap-3 px-3 text-left`}
            >
              <ClinicIcon name={key} className="h-7 w-7" />
              {name}
            </button>
          ))}
        </Choices>
      ) : (
        <>
          {choices.length > 1 && (
            <Choices label="Doctor" className="grid-cols-2">
              {choices.map((d) => (
                <button
                  key={d.doctor_id}
                  type="button"
                  aria-pressed={d === doctor}
                  onClick={() => setPicked({ department: department?.key, doctor: d.doctor_id })}
                  className={chip(d === doctor)}
                >
                  {d.name}
                </button>
              ))}
            </Choices>
          )}
          <Choices label="Day" className="grid-cols-4">
            {openDays.slice(0, DAYS).map((d) => (
              <button
                key={d.day}
                type="button"
                aria-pressed={d === day}
                aria-label={dayLabel(d.day)}
                onClick={() => setPicked({ ...picked, day: d.day, time: null })}
                className={chip(d === day)}
              >
                {dayLabel(d.day, { weekday: 'short' })} {Number(d.day.slice(8))}
              </button>
            ))}
          </Choices>
          <Choices label="Free times" className="grid-cols-3">
            {day.times.slice(0, TIMES).map((t) => (
              <button
                key={t.starts_at}
                type="button"
                aria-pressed={t === time}
                onClick={() => setPicked({ ...picked, day: day.day, time: t.starts_at })}
                className={chip(t === time)}
              >
                {timeLabel(t.time)}
              </button>
            ))}
          </Choices>

          {session && session.role !== 'patient' ? (
            <p className="mt-6 text-[14px] text-ink-secondary">
              You are signed in as {ROLE_NAMES[session.role]}. Only patients can book.
            </p>
          ) : (
            <>
              <RollButton
                type="button"
                onClick={book}
                className="mt-6 inline-flex h-[50px] w-full cursor-pointer items-center justify-center rounded-full bg-action text-[15.5px] font-semibold text-action-ink transition hover:bg-action-hover"
              >
                Book {dayLabel(day.day)}, {timeLabel(time.time)}
              </RollButton>
              <p className="mt-3 text-[13px] leading-[1.5] text-ink-secondary">
                {session ? 'Next, tell' : 'Next, sign in and tell'} the clinic what the visit is for.
                The time is not held until then.
              </p>
            </>
          )}
          <Link
            to={`/doctors/${doctor.doctor_id}`}
            className="mt-2 inline-flex min-h-11 items-center text-[14px] font-medium text-ink underline underline-offset-[3px] hover:no-underline"
          >
            See all days and times of {doctor.name}
          </Link>
        </>
      )}
    </section>
  );
}
