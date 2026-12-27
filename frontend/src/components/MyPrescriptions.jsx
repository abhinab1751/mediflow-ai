import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Pill, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel } from '../lib/appointments.js';
import { PrescriptionSheet } from './PrescriptionSheet.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // the doctor may sign or cancel while this page is open
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover';

/** The patient's own signed prescriptions. */
export function MyPrescriptions() {
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.myPrescriptions());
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

  const warning = failed && (
    <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger print:hidden">
      {rows ? 'Could not refresh. A prescription may have changed.' : 'Prescriptions could not be loaded.'}
    </p>
  );
  const page = rows?.find((r) => r.id === openId);
  if (page) {
    return (
      <>
        {warning}
        <div className="flex flex-wrap gap-2 print:hidden">
          <RollButton type="button" className={BUTTON} onClick={() => setOpenId(null)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            All prescriptions
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print or save as PDF
          </RollButton>
        </div>
        <PrescriptionSheet page={page} />
      </>
    );
  }
  return (
    <>
      {warning}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Your prescriptions</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">Written and signed by your doctor.</p>
        </div>
        {rows?.length ? (
          rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setOpenId(row.id)}
              className="flex w-full cursor-pointer flex-wrap gap-x-5 gap-y-1 border-b border-line px-6 py-4 text-left transition last:border-b-0 hover:bg-hover"
            >
              <span className="w-28 shrink-0 text-[13.5px] font-medium text-ink">{dayLabel(row.signed_day)}</span>
              <span className="min-w-0 flex-1 break-words text-[13.5px] text-ink">
                {row.medicines.map((m) => `${m.name} ${m.strength}`).join(', ')}
                <span className="block text-[12.5px] text-ink-secondary">{row.doctor.full_name}</span>
              </span>
              {row.cancelled && (
                <span className="text-[13px] font-semibold text-danger">Cancelled, do not use</span>
              )}
            </button>
          ))
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <Pill className="h-5 w-5 text-ink-muted" />
            <p className="text-[13px] text-ink-secondary">
              {rows ? 'No prescriptions yet.' : failed ? 'Not available.' : 'Loading…'}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
