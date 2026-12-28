import CATALOG from '../../../backend/app/catalog/checkups.json';
import { dayLabel, timeLabel } from './appointments.js';
import { radiationWarnings } from './tests.js';

// The server reads this same file, so both always show the same tests. An admin can change the
// prices, so pages take those from the server: see usePrices.js.
export { CATALOG };
export const PACKAGES = CATALOG.packages;
export const findPackage = (key) => PACKAGES.find((p) => p.key === key);

/** The same check as in backend/app/services/checkup_service.py. */
export const hasXray = (pack) =>
  radiationWarnings(pack.tests, { age_years: 0, pregnancy_status: 'pregnant' }).length > 0;

export const PREGNANT_TEXT =
  'This check-up has an X-ray, which can harm an unborn baby, so it cannot be booked here. Please book a visit with a doctor first.';

export const whenText = (row) => `${dayLabel(row.day)}, ${timeLabel(row.time)}`;

const TONES = {
  plain: 'border-line-strong bg-active text-ink',
  good: 'border-success-line bg-success-soft text-success',
  warn: 'border-warn-line bg-warn-soft text-warn',
  quiet: 'border-line bg-subtle text-ink-secondary',
};
const STATUS = {
  booked: ['Booked', 'plain'],
  past: ['Past', 'quiet'],
  done: ['Done', 'good'],
  no_show: ['Did not come', 'warn'],
  cancelled: ['Cancelled', 'quiet'],
};
export function checkupBadge(status) {
  const [label, tone] = STATUS[status];
  return { label, className: `rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium ${TONES[tone]}` };
}
