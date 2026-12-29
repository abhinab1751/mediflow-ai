import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { dayLabel, timeLabel } from './appointments.js';
import { todayText } from './profile.js';

const REFRESH_MS = 60000;

/** Everything that waits too long, for the menu number and the page "What's stuck". */
export function useStuck() {
  const [state, setState] = useState({ rows: null, failed: false });
  const reload = useCallback(async () => {
    try {
      setState({ rows: await api.stuck(), failed: false });
    } catch {
      setState((s) => ({ ...s, failed: true })); // an old list must not look up to date
    }
  }, []);
  useEffect(() => {
    reload();
    const timer = setInterval(reload, REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);
  return { ...state, mine: (state.rows || []).filter((row) => row.mine).length, reload };
}

const when = (row) => `${dayLabel(row.day)}, ${timeLabel(row.time)}`;

// icon is a name in ClinicIcon. tab is the doctor's page where this can be finished.
const KINDS = {
  urgent_form: {
    icon: 'alert', tab: 'today',
    text: () => 'Sent an urgent form, and no doctor has called them in yet.',
  },
  message: {
    icon: 'message', tab: 'concerns',
    text: (row) => `Wrote ${row.urgent ? 'an urgent' : 'a'} message, and no doctor has read it yet.`,
  },
  request: {
    icon: 'calendar', tab: 'schedule',
    text: (row) => `Asked ${row.doctor} for ${when(row)}, and has no answer yet.`,
  },
  open_visit: {
    icon: 'calendar', tab: 'schedule',
    text: (row) => `Had an appointment with ${row.doctor} on ${when(row)}. It is not marked as Done or Did not come.`,
  },
  result: {
    icon: 'tube', tab: 'tests',
    text: (row) => `Sent a test result to ${row.doctor}, and it has not been read yet.`,
  },
  report: { icon: 'document', tab: 'reports', text: () => 'Sent a report, and no doctor has read it yet.' },
  no_papers: {
    icon: 'bed', tab: 'stays',
    text: () => 'Went home from the hospital, and no doctor has signed the discharge papers yet.',
  },
  draft: { icon: 'sparkle', tab: 'queue', text: () => 'The AI summary of their health form waits for a doctor.' },
  test_no_result: {
    icon: 'tube', tab: 'tests',
    text: (row) =>
      `A test for ${row.doctor} was due by ${dayLabel(row.day)}, and there is still no result. The doctor decides what is next.`,
  },
  question: {
    icon: 'document',
    text: (row) => `${row.doctor || 'A doctor'} asked a question about a report. The patient has not answered yet.`,
  },
  test_later: {
    icon: 'tube',
    text: (row) => `Is late with a test for ${row.doctor}, and asked to be reminded on ${dayLabel(row.day)}.`,
  },
  offered: {
    icon: 'calendar',
    text: (row) =>
      `${row.doctor} wants to see them again around ${dayLabel(row.day)}. MediFlow shows them free times. If nothing is booked, reception gets a call to make on ${dayLabel(row.call_day)}.`,
  },
  cancelled: {
    icon: 'bell',
    text: (row) =>
      `${row.doctor} cancelled ${when(row)}. They have no account, so nobody has told them yet. ${
        row.clinic_reason ? `Tell the patient: “${row.clinic_reason}”` : 'No reason was given.'
      }`,
  },
  visit: {
    icon: 'calendar',
    text: (row) => `Did not come to ${row.doctor} on ${when(row)}. Ask if they want a new time.`,
  },
  test: {
    icon: 'tube',
    text: (row) =>
      `A test for ${row.doctor} was due by ${dayLabel(row.day)}, and no result has come in. For questions about it, ask ${row.doctor}.`,
  },
  follow_up: {
    icon: 'calendar',
    text: (row) => `${row.doctor} wants to see them again around ${dayLabel(row.day)}, and nothing is booked. Offer them a time.`,
  },
};

export const stuckKind = (row) => KINDS[row.kind];

/** How long it has waited, in whole days. Null when that says nothing. */
export function waitingText(row) {
  if (!row.since) return null;
  const days = Math.round((Date.parse(todayText()) - Date.parse(row.since)) / 86400000);
  if (days < 0) return null;
  return days === 0 ? 'Since today' : days === 1 ? '1 day' : `${days} days`;
}
