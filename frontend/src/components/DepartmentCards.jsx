import React from 'react';
import { Link } from 'react-router-dom';
import { DEPARTMENTS } from '../lib/departments.js';

const countText = (count) =>
  count === 0 ? 'No online booking yet' : `${count} ${count === 1 ? 'doctor' : 'doctors'}`;

/** One card for each department. Without the doctors, the cards show no count. */
export function DepartmentCards({ doctors = null, limit = DEPARTMENTS.length }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {DEPARTMENTS.slice(0, limit).map(({ key, name, about, icon: Icon }) => (
        <Link
          key={key}
          to={`/departments/${key}`}
          className="flex items-start gap-4 rounded-2xl border border-line bg-elevated p-5 transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-sm"
        >
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-hover text-ink">
            <Icon className="h-5 w-5" />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[16.5px] font-semibold tracking-[-0.02em] text-ink">{name}</span>
            <span className="text-[13.5px] leading-[1.5] text-ink-secondary">{about}</span>
            {doctors && (
              <span className="mt-1 text-[12.5px] text-ink-muted">
                {countText(doctors.filter((d) => d.department === key).length)}
              </span>
            )}
          </span>
        </Link>
      ))}
    </div>
  );
}
