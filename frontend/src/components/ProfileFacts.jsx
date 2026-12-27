import React from 'react';
import { allergyText } from '../lib/profile.js';

/** What the patient wrote in the profile, for the doctor. */
export function ProfileFacts({ profile }) {
  const contact = [profile.emergency_name, profile.emergency_relation, profile.emergency_phone]
    .filter(Boolean)
    .join(', ');
  const facts = [
    ['Allergies', allergyText(profile), Boolean(profile.allergies)],
    ['Medicines', profile.medicines],
    ['Long-term illnesses', profile.conditions],
    ['Blood group', profile.blood_group],
    ['Language', profile.language],
    ['Phone', profile.phone],
    ['Emergency contact', contact],
  ].filter(([, value]) => value);
  return (
    <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2 print:grid-cols-2">
      {facts.map(([label, value, important]) => (
        <div key={label} className="min-w-0 break-words">
          <dt className="inline text-ink-muted">{label}: </dt>
          <dd className={`inline whitespace-pre-line ${important ? 'font-semibold text-danger' : ''}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
