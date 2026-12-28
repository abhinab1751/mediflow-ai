// Made-up check-up bookings for demo mode, kept in this browser. It follows the same rules as
// backend/app/services/checkup_service.py.
import { addDays } from './appointments.js';
import { CATALOG, PREGNANT_TEXT, findPackage, hasXray } from './checkups.js';

const KEY = 'mediflow_demo_checkups_v1';
const PRICES_KEY = 'mediflow_demo_prices_v1';
const BOOKING_DAYS = 14;

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

function save(rows) {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows));
  } catch {
    // ignore
  }
}

const pad = (n) => String(n).padStart(2, '0');
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
const at = (day, time) => new Date(`${day}T${time}:00`);

const upcoming = (row) => row.status === 'booked' && Date.parse(row.starts_at) > Date.now();
const view = (row) => ({
  ...row,
  payment: row.payment || null,
  status: row.status === 'booked' && row.day < today() ? 'past' : row.status,
  can_cancel: upcoming(row),
  can_pay: upcoming(row) && !row.payment,
});
const refund = (row) => (row.payment ? { payment: 'refunded' } : {});
const byTime = (a, b) => a.starts_at.localeCompare(b.starts_at);

function priceChanges() {
  try {
    return JSON.parse(localStorage.getItem(PRICES_KEY)) || {};
  } catch {
    return {};
  }
}

export const demoCheckups = {
  priceList() {
    const changes = priceChanges();
    return CATALOG.packages.map(({ key, name, about, price }) => ({
      key, name, about, price, changed_at: null, changed_by: null, ...changes[key],
    }));
  },

  prices() {
    return Object.fromEntries(this.priceList().map((p) => [p.key, p.price]));
  },

  setPrice(key, price, changed_by) {
    const change = { price, changed_by, changed_at: new Date().toISOString() };
    localStorage.setItem(PRICES_KEY, JSON.stringify({ ...priceChanges(), [key]: change }));
    return this.priceList().find((p) => p.key === key);
  },

  days() {
    const taken = load().filter((r) => r.status !== 'cancelled');
    return Array.from({ length: BOOKING_DAYS }, (_, n) => addDays(today(), n + 1))
      .filter((day) => CATALOG.weekdays.includes((at(day, '12:00').getDay() + 6) % 7))
      .map((day) => ({
        day,
        times: CATALOG.times
          .map((time) => ({ starts_at: at(day, time).toISOString(), time }))
          .filter(
            (t) => taken.filter((r) => r.starts_at === t.starts_at).length < CATALOG.places_per_time,
          ),
      }));
  },

  mine: () => load().map(view).sort(byTime),

  book({ booking_id, package: key, starts_at, maybe_pregnant, price }, patient, consent) {
    if (!consent) throw fail(403, 'Consent is required. You can give it under Privacy & consent.');
    const rows = load();
    const done = rows.find((r) => r.id === booking_id);
    if (done) return view(done);
    const pack = findPackage(key);
    if (!pack) throw fail(404, 'This check-up is no longer offered.');
    const now = this.prices()[key];
    if (price !== now) throw fail(409, `The price is now ₹${now}. Please check it and book again.`);
    if (hasXray(pack)) {
      if (maybe_pregnant === null) throw fail(422, 'Please answer the question about pregnancy.');
      if (maybe_pregnant) throw fail(409, PREGNANT_TEXT);
    }
    if (rows.some((r) => view(r).can_cancel)) {
      throw fail(409, 'You already have a check-up booked. Cancel it first to change it.');
    }
    const day = this.days().find((d) => d.times.some((t) => t.starts_at === starts_at));
    if (!day) throw fail(409, 'This time is now full. Please choose another one.');
    const row = {
      id: booking_id,
      package: { ...pack, price },
      patient,
      day: day.day,
      time: day.times.find((t) => t.starts_at === starts_at).time,
      starts_at,
      status: 'booked',
      cancelled_by: null,
      clinic_reason: null,
    };
    save([...rows, row]);
    return view(row);
  },

  cancel(id) {
    const rows = load();
    const row = rows.find((r) => r.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (!view(row).can_cancel) {
      throw fail(409, 'This check-up can no longer be cancelled here. Please call the clinic.');
    }
    Object.assign(row, { status: 'cancelled', cancelled_by: 'patient', ...refund(row) });
    save(rows);
    return view(row);
  },

  /** Demo mode has no payment window: the click itself counts as paid. */
  pay(id) {
    const rows = load();
    const row = rows.find((r) => r.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (!view(row).can_pay) throw fail(409, 'This check-up can no longer be paid online.');
    row.payment = 'paid';
    save(rows);
    return { paid: true };
  },

  clinicList(consent) {
    const first = addDays(today(), -7);
    return this.mine()
      .filter((r) => r.day >= first)
      .map((r) => ({
        ...r,
        patient: consent ? r.patient : null,
        has_xray: hasXray(r.package),
        today: r.day === today(),
      }));
  },

  mark(id, step, reason) {
    const rows = load();
    const row = rows.find((r) => r.id === id);
    if (!row) throw fail(404, 'Not found.');
    if (row.status === 'cancelled') throw fail(409, 'This check-up was cancelled.');
    if (step === 'cancel') {
      if (row.status !== 'booked') throw fail(409, 'This check-up is already marked. Undo that first.');
      Object.assign(row, {
        status: 'cancelled', cancelled_by: 'clinic', clinic_reason: reason || null, ...refund(row),
      });
    } else {
      if (row.day > today()) throw fail(409, 'The day of this check-up has not come yet.');
      row.status = step;
    }
    save(rows);
    return view(row);
  },
};
