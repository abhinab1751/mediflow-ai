import React, { useState } from 'react';
import { dayLabel, timeLabel } from '../lib/appointments.js';

const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';

/** The chosen time with its day, or null when it is not free (any more). */
export function findTime(days, startsAt) {
  const day = days?.find((d) => d.times.some((t) => t.starts_at === startsAt));
  return day ? { day: day.day, ...day.times.find((t) => t.starts_at === startsAt) } : null;
}

/** Days with free times, and the times of one day. onPick gets starts_at, or null for a new day. */
export function TimePicker({ days, startsAt, onPick }) {
  const [day, setDay] = useState(null);
  const openDays = days.filter((d) => d.times.length > 0);
  const shownDay = openDays.find((d) => d.day === (day || findTime(days, startsAt)?.day)) || openDays[0];
  if (!shownDay) {
    return <p className="mt-3 text-[13.5px] text-ink-secondary">No free times in the next 14 days.</p>;
  }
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
              onPick(null);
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
            aria-pressed={t.starts_at === startsAt}
            onClick={() => onPick(t.starts_at)}
            className={`cursor-pointer rounded-lg border py-2 text-[13px] font-medium tabular-nums transition ${chosen(t.starts_at === startsAt)}`}
          >
            {timeLabel(t.time)}
          </button>
        ))}
      </div>
    </>
  );
}
