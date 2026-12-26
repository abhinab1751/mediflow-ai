import React from 'react';
import { Ticket } from 'lucide-react';

const TEXT = {
  waiting: 'Waiting for the doctor',
  with_doctor: 'With the doctor now',
  done: 'Visit finished',
};

/** What the patient sees: today's token number and where they are. */
export function VisitLine({ visit, urgent = false, className = '' }) {
  if (!visit) return null;
  // An urgent patient must never read this as "wait for your turn".
  const callNow = urgent && visit.status === 'waiting' && !visit.arrived;
  return (
    <div className={`flex items-center gap-1.5 text-[12.5px] font-medium ${callNow ? 'text-danger' : 'text-ink'} ${className}`}>
      <Ticket className="h-3.5 w-3.5" />
      Token {visit.token} · {callNow
        ? 'Do not wait. Call 112 or tell the clinic staff now.'
        : visit.arrived && visit.status === 'waiting'
          ? 'You have arrived. If you feel worse, tell the staff at once.'
          : TEXT[visit.status]}
    </div>
  );
}
