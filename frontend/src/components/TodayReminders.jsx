import React, { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { api } from '../lib/api.js';
import { timeLabel } from '../lib/appointments.js';
import { dayText, htmlLang, knownPhrase, say, typedText } from '../lib/patientText.js';
import { todayText } from '../lib/profile.js';
import { comingUp, medicinesToday } from '../lib/todayReminders.js';

const REFRESH_MS = 30000; // the doctor may sign or cancel while this page is open
const LINE = 'cursor-pointer break-words text-left font-medium hover:underline';

/** What the reminder emails are about. An email itself never says it. Tests are in TestReminders. */
export function TodayReminders({ onOpen, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    try {
      const [visits, checkups, prescriptions] = await Promise.all([
        api.myAppointments(),
        api.myCheckups(),
        api.myPrescriptions(),
      ]);
      const today = todayText();
      setData({
        visits: comingUp(visits, today),
        checkups: comingUp(checkups, today),
        times: medicinesToday(prescriptions, today),
      });
    } catch {
      setData(null); // better nothing than an old dose. The page below says what failed.
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data || !(data.visits.length || data.checkups.length || data.times.length)) return null;
  const when = (row) => ({ day: dayText(lang, row.day), time: timeLabel(row.time) });
  return (
    <section lang={htmlLang(lang)} className="flex flex-col gap-3 rounded-2xl border border-line-strong bg-elevated px-6 py-5 text-[14px] leading-relaxed text-ink">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em]">
        <Bell className="h-4 w-4" />
        {t('today_title')}
      </h2>
      {data.visits.map((row) => (
        <button key={row.id} type="button" onClick={() => onOpen('appointments')} className={LINE}>
          {t('visit', { doctor: row.doctor, ...when(row) })}
        </button>
      ))}
      {data.checkups.map((row) => (
        <div key={row.id}>
          <button type="button" onClick={() => onOpen('checkups')} className={LINE}>
            {t('checkup_soon', { name: row.package.name, ...when(row) })}
          </button>
          <p className="text-[13px] text-ink-secondary">
            {knownPhrase(lang, 'prep', row.package.prep) || <span lang="en">{row.package.prep}</span>}
          </p>
        </div>
      ))}
      {data.times.length > 0 && (
        <div>
          <h3 className="font-medium">{t('today_medicines')}</h3>
          <dl className="mt-1.5 flex flex-col gap-2">
            {data.times.map(({ time, medicines }) => (
              <div key={time} className="flex gap-4">
                <dt className="w-20 shrink-0 tabular-nums text-ink-secondary">{timeLabel(time)}</dt>
                <dd className="min-w-0 flex-1 break-words">
                  {medicines.map((m, index) => (
                    <div key={index}>
                      <span className="font-medium">{m.name} {m.strength}</span>
                      <span className="text-ink-secondary">
                        {' · '}
                        {[
                          lang === 'en' ? m.dose : knownPhrase(lang, 'dose', m.dose) || t('dose_as_written', { text: m.dose }),
                          m.food === 'any' ? '' : t(`food_${m.food}`),
                          m.note ? typedText(lang, 'note', m.note) : '',
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[12.5px] text-ink-muted">{t('today_medicines_note')}</p>
        </div>
      )}
    </section>
  );
}
