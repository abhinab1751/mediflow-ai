import React from 'react';
import { Bell } from 'lucide-react';
import { htmlLang, listDay, say } from '../lib/patientText.js';
import { dueSoon, dueText, patientPrepLines } from '../lib/reminders.js';
import { todayText } from '../lib/profile.js';
import { isToDo } from '../lib/tests.js';

/** Tests to do now, and the reminders from the doctor. No AI is used here. */
export function TestReminders({ orders, onOpen, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const asked = (o) => isToDo(o) && o.remind_day === todayText(); // the patient chose this day
  const due = [...new Set([...dueSoon(orders), ...(orders || []).filter(asked)])];
  const rows = (orders || []).filter((o) => due.includes(o) || (isToDo(o) && o.reminder));
  if (!rows.length) return null;
  return (
    <section lang={htmlLang(lang)} className="flex flex-col gap-3 rounded-xl border border-warn-line bg-warn-soft px-4 py-3.5 text-[13.5px] text-warn print:hidden">
      <h2 className="flex items-center gap-2 font-semibold">
        <Bell className="h-4 w-4" />
        {t('reminder_title')}
      </h2>
      {rows.map((order) => (
        <div key={order.id} className="flex flex-col items-start gap-1 break-words">
          {/* The doctor's own reminder is not translated, so these lines say the same facts. */}
          {(due.includes(order) || lang !== 'en') && <p className="font-medium">{dueText(order, lang)}</p>}
          {(order.reminder ? lang !== 'en' : !order.late) &&
            patientPrepLines(order, lang).map((line) => <p key={line}>{line}</p>)}
          {order.reminder && (
            <p>
              <span className="font-medium">
                {t('reminder_from', { doctor: order.doctor.full_name, day: listDay(lang, order.reminded_day) })}
              </span>{' '}
              {lang !== 'en' && <span className="text-[12.5px]">{t('own_words')}</span>}{' '}
              {order.reminder}
            </p>
          )}
          {onOpen && (
            <button type="button" onClick={onOpen} className="cursor-pointer font-medium underline">
              {t('open_tests')}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
