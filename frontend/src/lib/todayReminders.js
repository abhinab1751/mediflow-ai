// What a patient should remember today and tomorrow. The emails follow the same rules, in
// backend/app/services/reminder_service.py.
import CATALOG from '../../../backend/app/catalog/reminders.json';
import { addDays } from './appointments.js';

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

/** Today's medicines by time: [{ time: '08:00', medicines: [...] }]. Days and times are compared
    as text on the clinic's clock, as on the other pages. */
export function medicinesToday(prescriptions, today) {
  const times = new Map();
  for (const page of prescriptions.filter((p) => !p.cancelled)) {
    const signed = `${page.signed_day}T${page.signed_time}`;
    const since = daysBetween(page.signed_day, today);
    for (const medicine of page.medicines) {
      const end = `${addDays(page.signed_day, Number(medicine.days))}T${page.signed_time}`;
      if (medicine.frequency === 'weekly' && (since === 0 || since % 7 || since >= medicine.days)) continue;
      for (const time of CATALOG.medicine_times[medicine.frequency]) {
        const at = `${today}T${time}`;
        if (at >= signed && at < end) times.set(time, [...(times.get(time) || []), medicine]);
      }
    }
  }
  return [...times]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, medicines]) => ({ time, medicines }));
}

/** Booked for today or tomorrow, and not over yet. */
export const comingUp = (rows, today) =>
  rows.filter((r) => r.status === 'booked' && Date.parse(r.starts_at) > Date.now() && r.day <= addDays(today, 1));
