// The time that a visitor chose before signing in. It is in localStorage because the link in
// the sign-up email opens a second tab. Only the newest choice is kept.
const KEY = 'mediflow_picked_time_v1';
const KEEP_MS = 30 * 60 * 1000;

function save(pick) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...pick, saved: Date.now() }));
  } catch {
    // ignore
  }
}

function read() {
  try {
    const pick = JSON.parse(localStorage.getItem(KEY));
    return pick && Date.now() - pick.saved < KEEP_MS ? pick : null;
  } catch {
    return null;
  }
}

function clear() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** A time with one doctor. */
export const pickedTime = {
  save: (doctor_id, starts_at = null) => save({ doctor_id, starts_at }),
  get: () => (read()?.doctor_id ? read() : null),
  clear,
};

/** A check-up package, with a time or without. */
export const pickedCheckup = {
  save: (checkup, starts_at = null) => save({ checkup, starts_at }),
  get: () => (read()?.checkup ? read() : null),
  clear,
};
