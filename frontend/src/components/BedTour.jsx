import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { STATUS, WARDS, freeText } from '../lib/beds.js';
import { ServerNotice } from './PublicLayout.jsx';

// The 3D part is large, so it loads only here.
const BedWalk = lazy(() => import('./BedWalk.jsx').then((file) => ({ default: file.BedWalk })));
const REFRESH_MS = 10000; // someone may get a bed, or go home, while this page is open

/** The walk-through and the same beds as a list. It never shows who is in a bed. */
export function BedTour() {
  const [beds, setBeds] = useState(null);
  const [failed, setFailed] = useState(false);
  const [canDraw, setCanDraw] = useState(true);
  const walk = useRef(null);

  const load = useCallback(async () => {
    try {
      const next = await api.publicBeds();
      // The same beds again must not make the 3D picture work.
      setBeds((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!beds) return <ServerNotice failed={failed} onRetry={load} what="The beds" />;
  return (
    <div className="flex flex-col gap-5">
      {failed && (
        <p role="alert" className="rounded-[20px] border border-warn-line bg-warn-soft px-5 py-3.5 text-[15px] font-medium text-warn">
          The beds could not be refreshed. What you see may be out of date.
        </p>
      )}
      {canDraw ? (
        <Suspense
          fallback={
            <div role="status" className="grid h-[max(480px,min(74dvh,760px))] place-items-center rounded-3xl border border-line bg-hover text-[15px] font-medium text-ink-secondary">
              Opening the hospital…
            </div>
          }
        >
          <BedWalk beds={beds} walk={walk} onFailed={() => setCanDraw(false)} />
        </Suspense>
      ) : (
        <p className="rounded-[20px] border border-line bg-elevated px-5 py-4 text-[15px] text-ink">
          This browser cannot show the 3D rooms. The list below has the same beds.
        </p>
      )}
      <section aria-label="All beds" className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {WARDS.map((ward) => (
          <div key={ward.key} className="rounded-3xl border border-line bg-elevated p-5 md:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">{ward.name}</h2>
              <span className="text-[14.5px] font-medium text-ink-secondary">{freeText(ward, beds)}</span>
            </div>
            <p className="mt-1 text-[14.5px] leading-snug text-ink-secondary">{ward.about}</p>
            <ul className="mt-4 flex flex-wrap gap-2">
              {ward.beds.map((bed) => {
                const { label, className } = STATUS[beds[bed]];
                const look = `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13.5px] ${className}`;
                const text = (
                  <>
                    <strong className="font-semibold tabular-nums">{bed}</strong> {label}
                  </>
                );
                return (
                  <li key={bed}>
                    {canDraw ? (
                      <button type="button" aria-label={`Bed ${bed}, ${label}. Walk there`} onClick={() => walk.current?.toBed(bed)} className={`${look} cursor-pointer transition hover:border-ink`}>
                        {text}
                      </button>
                    ) : (
                      <span className={look}>{text}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
      <p className="text-[14px] leading-relaxed text-ink-secondary">
        The rooms are a drawing, not photos. Free and taken come from reception and are checked every
        few seconds. A free bed here is not a booking.
      </p>
    </div>
  );
}
