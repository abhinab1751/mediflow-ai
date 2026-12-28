import React from 'react';
import { Link } from 'react-router-dom';
import { DEPARTMENTS } from '../lib/departments.js';
import { ClinicIcon } from './ClinicIcon.jsx';

const countText = (count) =>
  count === 0 ? 'No online booking yet' : `${count} ${count === 1 ? 'doctor' : 'doctors'}`;

/** One field for each department. Without the doctors, the fields show no count. */
export function DepartmentCards({ doctors = null }) {
  return (
    <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
      {DEPARTMENTS.map(({ key, name, about }) => (
        <Link
          key={key}
          to={`/departments/${key}`}
          className="flex items-center gap-4 bg-elevated p-5 transition last:sm:max-lg:col-span-2 hover:bg-hover sm:flex-col sm:items-start sm:gap-5 sm:p-7"
        >
          <ClinicIcon name={key} className="h-10 w-10 sm:h-[52px] sm:w-[52px]" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[17.5px] font-semibold tracking-[-0.015em] text-ink">{name}</span>
            <span className="text-[14.5px] leading-[1.5] text-ink-secondary">{about}</span>
            {doctors && (
              <span className="mt-1 text-[13px] text-ink-muted">
                {countText(doctors.filter((d) => d.department === key).length)}
              </span>
            )}
          </span>
        </Link>
      ))}
    </div>
  );
}
