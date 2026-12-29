import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { STATUS, WARDS, freeBeds, wardOf } from '../lib/beds.js';
import { formatShortDate } from '../lib/utils.js';
import { useToast } from '../context/ToastContext.jsx';
import { EmptyState } from './EmptyState.jsx';
import { FindPatient } from './FindPatient.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 15000;
const BUTTON =
  'h-10.5 cursor-pointer rounded-full border border-line bg-elevated px-4.5 text-[14px] font-semibold text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-10.5 cursor-pointer rounded-full bg-action px-5 text-[14px] font-semibold text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50';
const LABEL = 'text-[14px] font-medium text-ink';
const FIELD =
  'h-12 w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] text-ink outline-none transition hover:border-line-strong focus:border-ink';

function Badge({ status }) {
  const { label, className } = STATUS[status];
  return <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12.5px] font-semibold ${className}`}>{label}</span>;
}

/** A patient, and the doctor who looks after them, for a free bed. */
function Admit({ bed, busy, onAdmit }) {
  const [patient, setPatient] = useState(null);
  const [doctors, setDoctors] = useState(null);
  const [doctorId, setDoctorId] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.receptionDoctors().then(setDoctors, () => setFailed(true));
  }, []);

  if (!patient) return <FindPatient onChoose={setPatient} />;
  const doctor = doctors?.find((d) => d.doctor_id === doctorId);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (doctor && !busy) onAdmit(patient, doctor);
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-[17px] font-semibold text-ink">{patient.name}</span>
        <span className="text-[15px] tabular-nums text-ink-secondary">{patient.phone || 'No phone number'}</span>
        <RollButton type="button" className={`${BUTTON} ml-auto`} onClick={() => setPatient(null)}>
          Another patient
        </RollButton>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="bed-doctor" className={LABEL}>Which doctor looks after this patient?</label>
        <select id="bed-doctor" required value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className={`${FIELD} sm:max-w-sm`}>
          <option value="">Choose a doctor</option>
          {doctors?.map((d) => (
            <option key={d.doctor_id} value={d.doctor_id}>{d.name}, {d.speciality}</option>
          ))}
        </select>
        {failed && <p role="alert" className="text-[14px] text-danger">The doctors could not be loaded. Please open this page again.</p>}
        {doctors?.length === 0 && <p className="text-[14px] text-ink-secondary">No doctor has saved working hours yet.</p>}
      </div>
      <RollButton type="submit" className={`${MAIN_BUTTON} self-start`} disabled={busy || !doctor}>
        Give bed {bed} to this patient
      </RollButton>
    </form>
  );
}

function InBed({ stay, beds, busy, onMove, onLeave }) {
  const [step, setStep] = useState(null); // move or leave
  const [target, setTarget] = useState('');
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[17px] font-semibold text-ink">{stay.patient || 'Details hidden'}</p>
        <p className="mt-0.5 text-[15px] text-ink-secondary">
          {[
            stay.patient ? stay.phone || 'No phone number' : 'This patient has withdrawn consent',
            stay.doctor,
            `in the hospital since ${formatShortDate(stay.admitted_at)}`,
            stay.papers ? 'discharge papers signed' : 'no discharge papers yet',
          ].filter(Boolean).join(' · ')}
        </p>
      </div>
      {!step && (
        <div className="flex flex-wrap gap-2">
          <RollButton type="button" className={BUTTON} onClick={() => setStep('move')}>Move to another bed</RollButton>
          <RollButton type="button" className={BUTTON} onClick={() => setStep('leave')}>The patient goes home</RollButton>
        </div>
      )}
      {step === 'move' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (target && !busy) onMove(target);
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex min-w-[220px] flex-1 flex-col gap-1.5 sm:max-w-sm">
            <label htmlFor="bed-target" className={LABEL}>New bed</label>
            <select id="bed-target" required value={target} onChange={(e) => setTarget(e.target.value)} className={FIELD}>
              <option value="">Choose a free bed</option>
              {WARDS.map((ward) => (
                <optgroup key={ward.key} label={ward.name}>
                  {freeBeds(ward, beds).map((key) => <option key={key}>{key}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
          <RollButton type="submit" className={`${MAIN_BUTTON} min-h-12`} disabled={busy || beds[target] !== 'free'}>Move</RollButton>
          <RollButton type="button" className={`${BUTTON} min-h-12`} onClick={() => setStep(null)}>Go back</RollButton>
        </form>
      )}
      {step === 'leave' && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[20px] border border-warn-line bg-warn-soft px-5 py-3.5">
          <p className="min-w-[220px] flex-1 text-[15px] text-warn">
            {!stay.papers && <strong className="block font-semibold">The discharge papers are not signed yet. Ask the doctor first.</strong>}
            Only when the doctor has said that this patient can go home. The bed is then cleaned.
          </p>
          <RollButton type="button" className={BUTTON} onClick={() => setStep(null)}>Go back</RollButton>
          <RollButton type="button" className={MAIN_BUTTON} disabled={busy} onClick={onLeave}>Yes, the patient has left</RollButton>
        </div>
      )}
    </div>
  );
}

/** For reception: every bed, who is in it, and giving, moving and freeing beds. */
export function BedBoard() {
  const { showToast } = useToast();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api.bedBoard());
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

  const run = async (work, message) => {
    setBusy(true);
    try {
      setRows(await work());
      setChosen(null);
      showToast(message);
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
      await load(); // someone else may have changed this bed
    }
    setBusy(false);
  };

  if (!rows) return <EmptyState card loaded={false} failed={failed} failedText="The beds could not be loaded." />;
  const beds = Object.fromEntries(rows.map((row) => [row.bed, row.status]));
  const open = rows.find((row) => row.bed === chosen);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15.5px] text-ink-secondary">
          <strong className="font-semibold text-ink">{rows.filter((row) => row.status === 'free').length} of {rows.length} beds are free.</strong>{' '}
          Visitors see only free or taken, never a name.
        </p>
        <Link to="/beds" className="text-[15px] font-medium text-ink underline underline-offset-[3px] hover:no-underline">
          See the walk-through
        </Link>
      </div>
      {failed && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">
          Could not refresh. This list may be out of date.
        </p>
      )}
      {WARDS.map((ward) => (
        <section key={ward.key} className="overflow-hidden rounded-3xl border border-line bg-elevated">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-5 py-4 md:px-6">
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{ward.name}</h2>
            <span className="text-[14px] text-ink-secondary">{freeBeds(ward, beds).length} of {ward.beds.length} free</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5 p-4 md:p-5">
            {rows.filter((row) => ward.beds.includes(row.bed)).map(({ bed, status, stay }) => (
              <button
                key={bed}
                type="button"
                aria-expanded={chosen === bed}
                onClick={() => setChosen(chosen === bed ? null : bed)}
                className={`flex min-h-22 cursor-pointer flex-col gap-1.5 rounded-2xl border px-4 py-3 text-left transition hover:bg-hover ${
                  chosen === bed ? 'border-ink bg-active' : 'border-line bg-canvas'
                }`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[17px] font-semibold tabular-nums text-ink">{bed}</span>
                  <Badge status={status} />
                </span>
                {stay && <span className="w-full truncate text-[14.5px] text-ink">{stay.patient || 'Details hidden'}</span>}
                {stay?.doctor && <span className="w-full truncate text-[13.5px] text-ink-muted">{stay.doctor}</span>}
              </button>
            ))}
          </div>
          {open && wardOf(open.bed) === ward && (
            <div key={`${open.bed}-${open.status}`} className="flex flex-col gap-4 border-t border-line px-5 py-5 md:px-6">
              <h3 className="text-[16px] font-semibold text-ink">Bed {open.bed}</h3>
              {open.status === 'free' && (
                <Admit
                  bed={open.bed}
                  busy={busy}
                  onAdmit={(patient, doctor) =>
                    run(() => api.admitToBed(open.bed, patient, doctor), `${patient.name} now has bed ${open.bed}.`)
                  }
                />
              )}
              {open.status === 'taken' && (
                <InBed
                  stay={open.stay}
                  beds={beds}
                  busy={busy}
                  onMove={(bed) =>
                    run(() => api.moveToBed(open.stay.admission_id, bed), `Moved to bed ${bed}. Bed ${open.bed} must be cleaned.`)
                  }
                  onLeave={() =>
                    run(() => api.leaveHospital(open.stay.admission_id), `Bed ${open.bed} must be cleaned now.`)
                  }
                />
              )}
              {open.status === 'cleaning' && (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="min-w-[220px] flex-1 text-[15px] text-ink-secondary">
                    Nobody can get this bed until it is clean.
                  </p>
                  <RollButton
                    type="button"
                    className={MAIN_BUTTON}
                    disabled={busy}
                    onClick={() => run(() => api.bedReady(open.bed), `Bed ${open.bed} is free.`)}
                  >
                    The bed is clean
                  </RollButton>
                </div>
              )}
            </div>
          )}
        </section>
      ))}
    </>
  );
}
