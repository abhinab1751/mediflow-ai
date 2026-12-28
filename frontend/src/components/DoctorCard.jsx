import React from 'react';
import { Link } from 'react-router-dom';
import { WEEKDAYS, dayLabel, timeLabel } from '../lib/appointments.js';
import { languageList, nextDay } from '../lib/departments.js';
import { initials } from '../lib/utils.js';
import { RollButton } from './RollButton.jsx';

/** A photo, or the initials: "Dr Demo Sen" gives DS. doctor can be anyone with a name. */
export function DoctorPhoto({ doctor, className }) {
  const shape = `shrink-0 rounded-2xl border border-line-strong ${className}`;
  if (doctor.photo) {
    return <img src={doctor.photo} alt={doctor.name} className={`${shape} object-cover`} />;
  }
  return (
    <span aria-hidden="true" className={`${shape} [container-type:size] inline-flex items-center justify-center bg-active text-ink`}>
      <span className="font-serif text-[42cqh] leading-none tracking-[-0.02em]">{initials(doctor.name)}</span>
    </span>
  );
}

export function Fact({ label, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[12.5px] text-ink-muted">{label}</span>
      {children}
    </div>
  );
}

function Pills({ items }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map(({ label, on = true, note }) => (
        <li
          key={label}
          className={`rounded-full border px-2.5 py-0.5 text-[12.5px] font-medium ${
            on ? 'border-line-strong bg-active text-ink' : 'border-line text-ink-muted'
          }`}
        >
          {label}
          {note && <span className="sr-only"> {note}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Languages({ doctor }) {
  const names = languageList(doctor.languages);
  if (!names.length) return null;
  return (
    <Fact label="Speaks">
      <Pills items={names.map((label) => ({ label }))} />
    </Fact>
  );
}

export function WorkingDays({ doctor }) {
  return (
    <Fact label="Sees patients on">
      <Pills
        items={WEEKDAYS.map((label, n) => {
          const on = doctor.weekdays.includes(n);
          return { label, on, note: on ? '' : '(not working)' };
        })}
      />
    </Fact>
  );
}

export function VideoVisits({ doctor }) {
  if (!doctor.video) return null;
  return (
    <Fact label="Visits">
      <Pills items={[{ label: 'At the clinic' }, { label: 'By video' }]} />
    </Fact>
  );
}

export function DoctorCard({ doctor }) {
  const next = nextDay(doctor);
  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-line bg-elevated p-6">
      <div className="flex items-center gap-4">
        <DoctorPhoto doctor={doctor} className="h-20 w-20" />
        <div className="min-w-0 break-words">
          <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">{doctor.name}</h2>
          <p className="text-[14px] text-ink-secondary">{doctor.speciality}</p>
          {doctor.qualification && <p className="text-[13px] text-ink-muted">{doctor.qualification}</p>}
        </div>
      </div>
      <Languages doctor={doctor} />
      <WorkingDays doctor={doctor} />
      <VideoVisits doctor={doctor} />
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-[13px] text-ink-secondary">
          {next
            ? `Next free: ${dayLabel(next.day)}, ${timeLabel(next.times[0].time)}`
            : 'No free times in the next 14 days'}
        </span>
        <RollButton
          as={Link}
          to={`/doctors/${doctor.doctor_id}`}
          aria-label={`View the profile of ${doctor.name}`}
          className="inline-flex h-9 items-center rounded-full bg-action px-4 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
        >
          View profile
        </RollButton>
      </div>
    </article>
  );
}
