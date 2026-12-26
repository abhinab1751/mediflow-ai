import React from 'react';
import { Bell } from 'lucide-react';
import { dayLabel } from '../lib/appointments.js';
import { dueSoon, dueText, prepLines } from '../lib/reminders.js';
import { isToDo } from '../lib/tests.js';

/** Tests to do now, and the reminders from the doctor. No AI is used here. */
export function TestReminders({ orders, onOpen }) {
  const due = dueSoon(orders);
  const rows = (orders || []).filter((o) => due.includes(o) || (isToDo(o) && o.reminder));
  if (!rows.length) return null;
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3.5 text-[13.5px] text-warn print:hidden">
      <h2 className="flex items-center gap-2 font-semibold">
        <Bell className="h-4 w-4" />
        Reminder about your tests
      </h2>
      {rows.map((order) => (
        <div key={order.id} className="flex flex-col items-start gap-1 break-words">
          {due.includes(order) && (
            <>
              <p className="font-medium">{dueText(order)}</p>
              {!order.late && !order.reminder && prepLines(order).map((line) => <p key={line}>{line}</p>)}
            </>
          )}
          {order.reminder && (
            <p>
              <span className="font-medium">
                {order.doctor.full_name}, {dayLabel(order.reminded_day)}:
              </span>{' '}
              {order.reminder}
            </p>
          )}
          {onOpen && (
            <button type="button" onClick={onOpen} className="cursor-pointer font-medium underline">
              Open your tests
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
