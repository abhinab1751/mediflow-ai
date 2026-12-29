import React, { useEffect, useRef, useState } from 'react';

// Icons in two colors, drawn for MediFlow. The movement is in index.css:
// icon-draw draws a line, icon-pop, icon-tilt and icon-beat move a part.
// The first keys are the departments of lib/departments.js.
const Draw = ({ tone, d }) => (
  <path className={`icon-draw ${tone ? 'icon-tone' : ''}`} pathLength="1" d={d} />
);

const SHAPES = {
  general: (
    <>
      <path className="icon-tone" d="M12 8v10a9 9 0 0 0 18 0V8" />
      <Draw d="M21 27v6a8 8 0 0 0 16 0v-4" />
      <circle className="icon-tone icon-pop" cx="37" cy="25" r="4" />
    </>
  ),
  cardiology: (
    <>
      <path
        className="icon-tone icon-beat"
        d="M24 41C11 31 6 25 6 17.500a9.2 9.2 0 0 1 18-3 9.2 9.2 0 0 1 18 3c0 7.5-5 13.5-18 23.500z"
      />
      <Draw d="M11 24h7l3-7 5 13 3-6h8" />
    </>
  ),
  oncology: (
    <>
      <Draw tone d="M16 42 30 18c3-6-1-12-6-12" />
      <Draw d="M32 42 18 18c-3-6 1-12 6-12" />
    </>
  ),
  orthopedics: (
    <>
      <g className="icon-tilt">
        <path
          transform="rotate(-45 24 24)"
          d="M15 20h18a5 5 0 1 1 7 4 5 5 0 1 1-7 4H15a5 5 0 1 1-7-4 5 5 0 1 1 7-4z"
        />
      </g>
      <Draw tone d="M8 20a15 15 0 0 1 12-12" />
      <Draw tone d="M40 28a15 15 0 0 1-12 12" />
    </>
  ),
  pediatrics: (
    <>
      <circle cx="24" cy="26" r="15" />
      <path d="M18.5 23.500v.1M29.5 23.500v.1" strokeWidth="4" />
      <Draw tone d="M24 11c-1-5 6-6 6-2 0 3-4 3-4 0" />
      <Draw tone d="M18 31c3 4 9 4 12 0" />
    </>
  ),
  gynaecology: (
    <>
      <g className="icon-tone icon-tilt">
        <circle cx="24" cy="10" r="5" />
        <circle cx="31.6" cy="15.5" r="5" />
        <circle cx="28.7" cy="24.5" r="5" />
        <circle cx="19.3" cy="24.5" r="5" />
        <circle cx="16.4" cy="15.5" r="5" />
      </g>
      <Draw d="M24 30v12M24 40c1-5 5-7 10-7" />
    </>
  ),
  dermatology: (
    <>
      <path d="M6 24c6-5 12 5 18 0s12 5 18 0" />
      <path className="icon-tilt" d="M18 23c0-8 3-13 9-15" />
      <Draw tone d="M6 32c6-5 12 5 18 0s12 5 18 0" />
      <Draw tone d="M6 40c6-5 12 5 18 0s12 5 18 0" />
    </>
  ),
  ent: (
    <>
      <path d="M13 21a11 11 0 0 1 22 0c0 8-7 8-7 15a6 6 0 0 1-11 3" />
      <Draw tone d="M19 22a5 5 0 0 1 10 0c0 4-5 4-5 9" />
    </>
  ),
  neurology: (
    <>
      <path d="M22 9a6 6 0 0 0-10 4 7 7 0 0 0-4 11 7 7 0 0 0 4 10 6 6 0 0 0 10 3zM15 20c3 0 4 2 4 4" />
      <path
        className="icon-tone icon-beat"
        d="M26 9a6 6 0 0 1 10 4 7 7 0 0 1 4 11 7 7 0 0 1-4 10 6 6 0 0 1-10 3zM33 28c-3 0-4-2-4-4"
      />
    </>
  ),
  home: (
    <>
      <path d="M7 22 24 7l17 15v18a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" />
      <Draw tone d="M19 42V28h10v14" />
    </>
  ),
  bed: (
    <>
      <path d="M5 9v31M5 34h38M43 40V28a6 6 0 0 0-6-6H21v12" />
      <circle className="icon-tone icon-pop" cx="13" cy="24" r="4.5" />
      <Draw tone d="M27 13h10M32 8v10" />
    </>
  ),
  calendar: (
    <>
      <rect x="7" y="10" width="34" height="31" rx="6" />
      <path d="M16 5v9M32 5v9" />
      <Draw tone d="M7 20h34" />
      <Draw tone d="M17 31l5 4 9-9" />
    </>
  ),
  pill: (
    <g className="icon-tilt">
      <rect transform="rotate(-45 24 24)" x="6" y="15" width="36" height="18" rx="9" />
      <path className="icon-tone" d="M17.5 17.5l13 13" />
    </g>
  ),
  tube: (
    <>
      <path d="M17 6h14M20 6v14L9 38a3 3 0 0 0 3 4h24a3 3 0 0 0 3-4L28 20V6" />
      <Draw tone d="M15 30h18" />
    </>
  ),
  document: (
    <>
      <path d="M12 5h16l10 10v26a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
      <Draw tone d="M17 24h14" />
      <Draw tone d="M17 32h9" />
    </>
  ),
  book: (
    <>
      <path d="M24 12c-4-4-10-4-18-4v29c8 0 14 0 18 4 4-4 10-4 18-4V8c-8 0-14 0-18 4z" />
      <Draw tone d="M24 12v29" />
    </>
  ),
  person: (
    <>
      <circle className="icon-tone icon-pop" cx="24" cy="16" r="9" />
      <Draw d="M8 42c1-10 8-14 16-14s15 4 16 14" />
    </>
  ),
  people: (
    <>
      <circle className="icon-tone icon-pop" cx="18" cy="16" r="7" />
      <path d="M5 40c0-9 6-13 13-13s13 4 13 13" />
      <Draw tone d="M31 10a7 7 0 0 1 0 13" />
      <Draw tone d="M35 28c5 2 8 6 8 12" />
    </>
  ),
  sparkle: (
    <>
      <path d="M12 5h16l10 10v26a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
      <path className="icon-tone icon-pop" d="M24 18l2.5 7.5L34 28l-7.5 2.5L24 38l-2.5-7.5L14 28l7.5-2.5z" />
    </>
  ),
  add: (
    <>
      <rect x="7" y="10" width="34" height="31" rx="6" />
      <path d="M16 5v9M32 5v9M7 20h34" />
      <Draw tone d="M24 25v11" />
      <Draw tone d="M18.5 30.5h11" />
    </>
  ),
  bell: (
    <>
      <path className="icon-tilt" d="M7 35a17 17 0 0 1 34 0z" />
      <Draw d="M5 41h38" />
      <Draw tone d="M24 18v-7" />
      <Draw tone d="M19 10h10" />
    </>
  ),
  rupee: (
    <>
      <circle cx="24" cy="24" r="18" />
      <Draw tone d="M17 15h14" />
      <Draw tone d="M17 21h14" />
      <path className="icon-tone" d="M20 15c9 0 9 12 0 12h-2l9 8" />
    </>
  ),
  clock: (
    <>
      <circle cx="24" cy="24" r="18" />
      <Draw tone d="M24 13v11l8 5" />
    </>
  ),
  alert: (
    <>
      <path d="M24 6 43 40H5z" />
      <Draw tone d="M24 18v11M24 34.5v.1" />
    </>
  ),
  message: (
    <>
      <path d="M8 9h32a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H22l-9 8v-8H8a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3z" />
      <Draw tone d="M14 18h20" />
      <Draw tone d="M14 25h12" />
    </>
  ),
  checklist: (
    <>
      <rect x="9" y="9" width="30" height="34" rx="5" />
      <rect className="icon-tone" x="17" y="4" width="14" height="9" rx="3" />
      <Draw tone d="M17 23h14" />
      <Draw tone d="M17 31h9" />
    </>
  ),
  shield: (
    <>
      <path d="M24 5l15 5v13c0 10-6 16-15 20C15 39 9 33 9 23V10z" />
      <Draw tone d="M17 24l5 5 10-11" />
    </>
  ),
};

/** It moves once when it comes into view, and again when the pointer is on its link or button. */
export function ClinicIcon({ name, className = 'h-12 w-12' }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        watcher.disconnect();
      },
      { threshold: 0.5 },
    );
    watcher.observe(ref.current);
    return () => watcher.disconnect();
  }, []);

  return (
    <svg
      ref={ref}
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={`clinic-icon shrink-0 ${seen ? '' : 'is-waiting'} ${className}`}
    >
      {SHAPES[name] || SHAPES.general}
    </svg>
  );
}
