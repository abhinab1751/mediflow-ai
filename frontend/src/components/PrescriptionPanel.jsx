import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  EMPTY_MEDICINE,
  EMPTY_PRESCRIPTION,
  SEX,
  toPayload,
  missingDetails,
  worthAdding,
} from '../lib/prescription.js';
import { fillPrescription } from '../lib/doctorNotes.js';
import { ageProblem, allergyText, patientDetails } from '../lib/profile.js';
import { LanguagePicker, PatientReads } from './LanguagePicker.jsx';
import { NotesBox } from './NotesBox.jsx';
import { MedicineRow } from './MedicineRow.jsx';
import { PrescriberForm } from './PrescriberForm.jsx';
import { PrescriptionSheet } from './PrescriptionSheet.jsx';
import { dayLabel } from '../lib/appointments.js';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';

function Field({ id, label, wide = '', children }) {
  return (
    <div className={`flex flex-col gap-1.5 ${wide}`}>
      <label htmlFor={id} className="text-[12.5px] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}

function SignedList({ rows, onOpen }) {
  if (!rows.length) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">
        Earlier prescriptions
      </h2>
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          onClick={() => onOpen(row)}
          className="flex w-full cursor-pointer flex-wrap gap-x-5 gap-y-1 border-b border-line px-6 py-3.5 text-left text-[13px] transition last:border-b-0 hover:bg-hover"
        >
          <span className="w-28 shrink-0 font-medium text-ink">{dayLabel(row.signed_day)}</span>
          <span className="min-w-0 flex-1 break-words text-ink-secondary">
            {row.medicines.map((m) => `${m.name} ${m.strength}`).join(', ')}
          </span>
          {row.cancelled && <span className="font-medium text-danger">Cancelled</span>}
        </button>
      ))}
    </section>
  );
}

/** desk: only for a patient without an account, who gets everything on paper. */
function SignedPage({ page, mine, desk, onClose, onCancelled }) {
  const { showToast } = useToast();
  const [reason, setReason] = useState(null); // null: not cancelling
  const [lang, setLang] = useState('en');
  const [busy, setBusy] = useState(false);

  const cancel = async () => {
    setBusy(true);
    try {
      onCancelled(await api.cancelPrescription(page.id, reason.trim()));
      showToast(
        desk
          ? `Prescription cancelled. Please call the patient on ${desk.phone}.`
          : 'Prescription cancelled. The patient can see this.',
      );
      setReason(null);
    } catch (err) {
      showToast(err.message || 'Could not cancel.', 'danger');
    }
    setBusy(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <RollButton type="button" className={BUTTON} onClick={onClose}>
          Close
        </RollButton>
        <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
          <Printer className="h-3.5 w-3.5" />
          Print
        </RollButton>
        {mine && !page.cancelled && reason === null && (
          <RollButton type="button" className={BUTTON} onClick={() => setReason('')}>
            Cancel this prescription
          </RollButton>
        )}
      </div>
      {desk && !page.cancelled && (
        <div className="flex flex-col gap-3 rounded-xl border border-line-strong bg-elevated px-4 py-3.5 print:hidden">
          <p className="text-[13.5px] font-medium text-ink">
            Print this page and give it to the patient. They have no account, so they cannot see it online.
          </p>
          <LanguagePicker lang={lang} onPick={setLang} label="Also print how to take each medicine in" />
        </div>
      )}
      {reason !== null && (
        <div className="flex flex-col gap-3 rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 print:hidden">
          <label htmlFor="cancel_reason" className="text-[13px] font-medium text-danger">
            {desk
              ? `Why? This patient has no account and will not see this, so call them on ${desk.phone}.`
              : 'Why? The patient will read this.'}{' '}
            A page that is already printed still has to be taken back.
          </label>
          <input
            id="cancel_reason"
            className={FIELD}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <RollButton type="button" className={BUTTON} onClick={() => setReason(null)}>
              Keep it
            </RollButton>
            <RollButton
              type="button"
              className={`${BUTTON} text-danger`}
              disabled={busy || reason.trim().length < 3}
              onClick={cancel}
            >
              Yes, cancel it
            </RollButton>
          </div>
        </div>
      )}
      <PrescriptionSheet page={page} lang={lang} />
    </>
  );
}

/** Write, check, sign. The doctor decides everything. AI only sorts the doctor's own notes. */
export function PrescriptionPanel({ intakeId, notes, onNotes, onOrderTests }) {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState({ ...EMPTY_PRESCRIPTION, medicines: [{ ...EMPTY_MEDICINE }] });
  const [checked, setChecked] = useState(null); // the answer of the check, while previewing
  const [accepted, setAccepted] = useState(false);
  const [open, setOpen] = useState(null); // a signed prescription
  const [editingDetails, setEditingDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const newId = useRef(crypto.randomUUID()); // one id for each new prescription
  const filled = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await api.startPrescription(intakeId);
      setData(next);
      setProblem('');
      const details = patientDetails(next);
      if (!filled.current && details) {
        const { name, address, sex } = details;
        // The doctor asked about allergies a moment ago, at the start of this visit.
        const asked = next.desk && { allergies: next.desk.allergies, no_allergies: !next.desk.allergies };
        setForm((f) => ({ ...f, patient_name: name, patient_address: address, sex, ...asked }));
      }
      filled.current = true;
    } catch (err) {
      setData(null);
      setProblem(err.message || 'Could not load this page.');
    }
  }, [intakeId]);

  useEffect(() => {
    load();
  }, [load]);

  const { draft, done } = notes;
  const waitingDraft = done.includes('prescription') ? null : draft;
  useEffect(() => {
    if (waitingDraft) setForm((f) => fillPrescription(f, waitingDraft));
  }, [waitingDraft]);

  if (!data) {
    return problem ? (
      <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
        {problem}
      </p>
    ) : (
      <Loading card />
    );
  }

  if (open) {
    return (
      <SignedPage
        page={open}
        mine={open.mine}
        desk={data.desk}
        onClose={() => setOpen(null)}
        onCancelled={(page) => {
          setOpen({ ...page, mine: true });
          load();
        }}
      />
    );
  }

  if (!data.prescriber || editingDetails) {
    return (
      <PrescriberForm
        details={data.prescriber}
        onClose={() => setEditingDetails(false)}
        onSaved={async () => {
          await load();
          setEditingDetails(false);
        }}
      />
    );
  }

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const setMedicine = (index, medicine) =>
    setForm({ ...form, medicines: form.medicines.map((m, i) => (i === index ? medicine : m)) });
  const missing = missingDetails(form);
  const testsInNotes = done.includes('tests') ? [] : draft?.tests.names || [];

  const check = async () => {
    setBusy(true);
    try {
      setChecked(await api.checkPrescription(intakeId, toPayload(form)));
      setAccepted(false);
      window.scrollTo(0, 0);
    } catch (err) {
      showToast(err.message || 'Could not check the prescription.', 'danger');
    }
    setBusy(false);
  };

  const sign = async () => {
    setBusy(true);
    try {
      const page = await api.signPrescription(intakeId, {
        ...toPayload(form),
        prescription_id: newId.current,
        accepted: checked.warnings.map((w) => w.id),
      });
      newId.current = crypto.randomUUID();
      setForm({ ...form, medicines: [{ ...EMPTY_MEDICINE }], diagnosis: '', advice: '', follow_up_days: '' });
      onNotes({ ...notes, done: [...done, 'prescription'] });
      setOpen({ ...page, mine: true });
      showToast(data.desk ? 'Signed. Print it for the patient.' : 'Signed. The patient can see it now.');
      load();
    } catch (err) {
      showToast(err.message || 'Could not sign.', 'danger');
    }
    setChecked(null); // after a refusal the doctor checks again
    setBusy(false);
  };

  if (checked) {
    const { blocked, warnings } = checked;
    const payload = toPayload(form);
    return (
      <>
        {blocked.length > 0 && (
          <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger">
            <strong className="font-semibold">This cannot be signed here.</strong>
            <ul className="mt-1 list-disc pl-5">
              {blocked.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
        )}
        {warnings.length > 0 && (
          <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger">
            <strong className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              Check before you sign
            </strong>
            <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5">
              {warnings.map((w) => (
                <li key={w.id}>{w.message}</li>
              ))}
            </ul>
            {blocked.length === 0 && (
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                />
                I have read these warnings and still want to prescribe this.
              </label>
            )}
          </div>
        )}
        <p className="text-[12.5px] text-ink-secondary">
          {warnings.length || blocked.length ? 'This' : 'No warning from this. It'} is a short fixed
          list that no doctor has reviewed yet. It does not check doses, kidney or liver problems, or
          every medicine. Please check the page yourself.
        </p>
        <PrescriptionSheet
          page={{
            ...payload,
            doctor: data.prescriber,
            patient: {
              name: payload.patient_name,
              address: payload.patient_address,
              age_years: data.age_years,
              sex: payload.sex,
            },
          }}
        />
        <div className="flex flex-wrap gap-2">
          <RollButton type="button" className={BUTTON} onClick={() => setChecked(null)}>
            Change it
          </RollButton>
          <RollButton
            type="button"
            className={MAIN_BUTTON}
            disabled={busy || blocked.length > 0 || (warnings.length > 0 && !accepted)}
            onClick={sign}
          >
            {data.desk ? 'Sign' : 'Sign and give to the patient'}
          </RollButton>
        </div>
      </>
    );
  }

  return (
    <>
      {data.not_seen && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          {data.not_seen}
        </p>
      )}
      {ageProblem(data) && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          {ageProblem(data)}
        </p>
      )}
      <PatientReads language={data.profile?.language}>
        How much, when and for how many days are translated. The signed page stays in English, and most
        notes and advice you type stay as you wrote them.
      </PatientReads>
      {!data.desk && (
        <NotesBox
          intakeId={intakeId}
          notes={notes}
          onNotes={onNotes}
          blocked={Boolean(data.not_seen)}
          replaces={Boolean(form.diagnosis || form.advice || form.medicines.some((m) => m.name))}
          missing={waitingDraft ? missing : []}
          optional={waitingDraft ? worthAdding(form, data) : []}
          other={
            testsInNotes.length > 0 && {
              text: `Your notes also have tests: ${testsInNotes.join(', ')}.`,
              label: 'Go to Order tests',
              onOpen: onOrderTests,
            }
          }
        />
      )}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
              New prescription for {data.patient}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">
              {data.age_years} years ·{' '}
              {{ pregnant: 'pregnant', after_birth: 'gave birth recently', no: 'not pregnant' }[
                data.pregnancy_status
              ] || 'pregnancy question not answered'}{' '}
              · “{data.main_concern.slice(0, 120)}”
            </p>
          </div>
          <RollButton type="button" className={BUTTON} onClick={() => setEditingDetails(true)}>
            Your details
          </RollButton>
        </div>

        <div className="flex flex-col gap-5 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Field id="patient_name" label="Patient's name (made-up)" wide="sm:col-span-2">
              <input id="patient_name" className={FIELD} maxLength={80} value={form.patient_name} onChange={set('patient_name')} />
            </Field>
            <Field id="patient_sex" label="Sex">
              <select id="patient_sex" className={FIELD} value={form.sex} onChange={set('sex')}>
                <option value="">Choose…</option>
                {Object.entries(SEX).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="diagnosis" label="Diagnosis (optional)">
              <input id="diagnosis" className={FIELD} maxLength={200} value={form.diagnosis} onChange={set('diagnosis')} />
            </Field>
            <Field id="patient_address" label="Address (made-up)" wide="sm:col-span-4">
              <input id="patient_address" className={FIELD} maxLength={200} value={form.patient_address} onChange={set('patient_address')} />
            </Field>
          </div>

          <div className="flex flex-col gap-2">
            <Field id="allergies" label="Allergies: ask the patient every time">
              <input
                id="allergies"
                className={FIELD}
                maxLength={200}
                disabled={form.no_allergies}
                value={form.no_allergies ? '' : form.allergies}
                onChange={set('allergies')}
                placeholder="e.g. penicillin"
              />
            </Field>
            {data.profile && (
              <span className={`text-[12.5px] ${data.profile.allergies ? 'font-medium text-danger' : 'text-ink-secondary'}`}>
                In the patient&apos;s profile: {allergyText(data.profile)}
              </span>
            )}
            {data.desk && (
              <span className={`text-[12.5px] ${data.desk.allergies ? 'font-medium text-danger' : 'text-ink-secondary'}`}>
                Asked at the start of this visit: {data.desk.allergies || 'none known'}
              </span>
            )}
            {data.desk?.medicines && (
              <span className="text-[12.5px] text-ink-secondary">
                Medicines the patient takes now: {data.desk.medicines.replace(/\s*\n\s*/g, ', ')}
              </span>
            )}
            {data.profile?.medicines && (
              <span className="text-[12.5px] text-ink-secondary">
                Medicines in the profile: {data.profile.medicines.replace(/\s*\n\s*/g, ', ')}
              </span>
            )}
            {data.last && (
              <span className="text-[12.5px] text-ink-secondary">
                Last time: {data.last.allergies || 'none known'}
              </span>
            )}
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={form.no_allergies}
                onChange={(e) => setForm({ ...form, no_allergies: e.target.checked })}
              />
              I asked. The patient has no known allergies.
            </label>
          </div>

          {form.medicines.map((medicine, index) => (
            <MedicineRow
              key={index}
              index={index}
              medicine={medicine}
              onChange={(next) => setMedicine(index, next)}
              onRemove={() =>
                setForm({ ...form, medicines: form.medicines.filter((_, i) => i !== index) })
              }
            />
          ))}
          <div>
            <RollButton
              type="button"
              className={BUTTON}
              disabled={form.medicines.length >= 12}
              onClick={() => setForm({ ...form, medicines: [...form.medicines, { ...EMPTY_MEDICINE }] })}
            >
              <Plus className="h-3.5 w-3.5" />
              Add medicine
            </RollButton>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Field id="advice" label="Advice (optional)" wide="sm:col-span-3">
              <textarea
                id="advice"
                maxLength={600}
                value={form.advice}
                onChange={set('advice')}
                className="min-h-[72px] rounded-lg border border-line bg-surface p-3 text-[13.5px] text-ink outline-none transition hover:border-line-strong focus:border-ink"
              />
            </Field>
            <Field id="follow_up_days" label="Come back after (days)">
              <input id="follow_up_days" type="number" min={1} max={180} className={FIELD} value={form.follow_up_days} onChange={set('follow_up_days')} />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <RollButton
              type="button"
              className={MAIN_BUTTON}
              disabled={busy || missing.length > 0 || Boolean(data.not_seen)}
              onClick={check}
            >
              Check and preview
            </RollButton>
            {missing.length > 0 && <span className="text-[12.5px] text-ink-secondary">{missing[0]}</span>}
          </div>
        </div>
      </section>
      <SignedList rows={data.prescriptions} onOpen={setOpen} />
    </>
  );
}
