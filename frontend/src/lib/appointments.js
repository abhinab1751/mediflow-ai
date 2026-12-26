export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Days and times come from the clinic's own clock as text, so the browser's time zone
// can never move an appointment to another hour.
export function dayLabel(day, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString(undefined, options);
}

export function timeLabel(time) {
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function addDays(day, count) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10);
}

const TONES = {
  plain: 'border-line-strong bg-active text-ink',
  good: 'border-success-line bg-success-soft text-success',
  warn: 'border-warn-line bg-warn-soft text-warn',
  quiet: 'border-line bg-subtle text-ink-secondary',
};

const STATUS = {
  requested: ['Waiting for approval', 'warn'],
  expired: ['Not answered in time', 'quiet'],
  booked: ['Booked', 'plain'],
  form_sent: ['Form sent', 'good'],
  with_doctor: ['With doctor', 'plain'],
  done: ['Done', 'good'],
  no_show: ['Did not come', 'warn'],
  past: ['Past', 'quiet'],
  cancelled: ['Cancelled', 'quiet'],
};

export function statusOf(status) {
  const [label, tone] = STATUS[status] || [status, 'quiet'];
  return { label, className: `rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium ${TONES[tone]}` };
}
