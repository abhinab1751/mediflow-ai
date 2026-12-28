import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { Loading } from './EmptyState.jsx';
import { PrescriberForm } from './PrescriberForm.jsx';

/** The doctor's own page. The same details are printed on prescriptions. */
export function DoctorProfile({ onSaved }) {
  const [details, setDetails] = useState(undefined); // undefined: loading, null: never saved
  const [problem, setProblem] = useState('');

  const load = useCallback(async () => {
    try {
      const next = await api.myDetails();
      setDetails(next);
      if (next) onSaved(next.full_name);
    } catch (err) {
      setProblem(err.message || 'Could not load your profile.');
    }
  }, [onSaved]);
  useEffect(() => {
    load();
  }, [load]);

  if (problem) {
    return (
      <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
        {problem}
      </p>
    );
  }
  if (details === undefined) return <Loading card />;
  return <PrescriberForm key={details ? 'saved' : 'new'} details={details} onSaved={load} />;
}
