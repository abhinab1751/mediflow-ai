import React from 'react';
import { MapPin, Phone } from 'lucide-react';
import { CONFIG } from '../lib/config.js';

const maps = (query) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

/** Always at the top of the page. Its height is --bar-h, set in App.jsx. */
export function EmergencyBar() {
  const { phone, address } = CONFIG.emergency;
  return (
    <aside
      aria-label="Emergency help"
      className="sticky top-0 z-[60] flex h-(--bar-h) items-center justify-center gap-3 bg-[#b42318] px-4 text-[13.5px] text-white sm:gap-5 print:hidden"
    >
      <span className="font-medium">
        Emergency?
        <span className="hidden lg:inline"> Do not book or wait. Help is there day and night.</span>
      </span>
      <a
        href={`tel:${phone.replace(/[^+\d]/g, '')}`}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 font-semibold text-[#b42318] transition hover:bg-[#fef0ee]"
      >
        <Phone className="h-3.5 w-3.5" />
        Call {phone}
      </a>
      <a
        href={maps(address || 'emergency hospital near me')}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-w-0 items-center gap-1.5 underline underline-offset-[3px] hover:no-underline"
      >
        <MapPin className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{address || 'Nearest hospital'}</span>
      </a>
    </aside>
  );
}
