// The time that a visitor chose before signing in. It is in localStorage because the link in
// the sign-up email opens a second tab.
const KEY = 'mediflow_picked_time_v1';
const KEEP_MS = 30 * 60 * 1000;

export const pickedTime = {
  save(doctor_id, starts_at = null) {
    try {
      localStorage.setItem(KEY, JSON.stringify({ doctor_id, starts_at, saved: Date.now() }));
    } catch {
      // ignore
    }
  },

  get() {
    try {
      const pick = JSON.parse(localStorage.getItem(KEY));
      return pick && Date.now() - pick.saved < KEEP_MS ? pick : null;
    } catch {
      return null;
    }
  },

  clear() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  },
};
