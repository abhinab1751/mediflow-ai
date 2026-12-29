import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { dayLabel } from './appointments.js';

const REFRESH_MS = 30000;
export const LONG_DAY = { day: 'numeric', month: 'long', year: 'numeric' };
export const MAX_COURSE = 8000;

/** Patients in a hospital bed and those who just left, for the menu number and the page. */
export function useStays() {
  const [state, setState] = useState({ rows: null, failed: false });
  const reload = useCallback(async () => {
    try {
      setState({ rows: await api.stays(), failed: false });
    } catch {
      setState((s) => ({ ...s, failed: true })); // an old list must not look up to date
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { ...state, here: (state.rows || []).filter((row) => !row.left_day).length, reload };
}

// For the doctor. The patient reads the words in patientWords.json.
export const TEST_STATE = {
  read: 'Result read by a doctor',
  unread: 'Result not read yet',
  question: 'Question to the patient is open',
  open: 'No result yet',
};

export const WITHOUT_AI = {
  no_account: 'This patient has no account and has not agreed to AI, so this is the record in fixed words.',
  urgent: 'An urgent form of this patient still waits for a doctor, so no AI was used. This is the record in fixed words.',
  unavailable: 'The AI did not answer, so this is the record in fixed words. You can try again.',
  demo: 'Demo mode has no AI, so this is the record in fixed words.',
};

/** "26 Dec to 29 Dec" */
export const stayDays = (row) =>
  row.left_day
    ? `${dayLabel(row.admitted_day)} to ${dayLabel(row.left_day)}`
    : `since ${dayLabel(row.admitted_day)}`;

export const EMPTY_PAPER = { condition: '', course: '', draft_id: null };

/** What the doctor still has to fill in. The server checks again. */
export function missingOnPaper(form) {
  const missing = [];
  const need = (ok, message) => ok || missing.push(message);
  need(form.patient_name.trim().length >= 2, "Write the patient's name.");
  need(form.age_years !== '' && Number(form.age_years) >= 0 && Number(form.age_years) <= 120, "Write the patient's age.");
  need(form.sex, "Choose the patient's sex.");
  need(form.no_allergies || form.allergies.trim(), 'Ask about allergies: write them, or tick that there are none.');
  need(form.diagnosis.trim().length >= 2, 'Write the diagnosis.');
  need(form.course.trim().length >= 10, 'Write what happened in the hospital.');
  need(form.course.length <= MAX_COURSE, `Shorten what happened in the hospital to ${MAX_COURSE} letters.`);
  need(form.condition.trim().length >= 3, 'Write how the patient is now.');
  return missing;
}
