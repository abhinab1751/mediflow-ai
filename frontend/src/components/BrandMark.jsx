import React from 'react';

export function BrandMark({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="7" cy="6" r="2.2" />
      <circle cx="12" cy="6" r="2.2" />
      <circle cx="17" cy="6" r="2.2" />
      <circle cx="9.5" cy="11.5" r="2.1" />
      <circle cx="14.5" cy="11.5" r="2.1" />
      <circle cx="12" cy="17" r="2.1" />
    </svg>
  );
}
