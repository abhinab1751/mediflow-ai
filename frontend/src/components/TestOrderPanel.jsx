import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { dayLabel } from '../lib/appointments.js';
import { SEX } from '../lib/prescription.js';
import {
  WHEN,
  allTestNames,
  findTest,
  isOpen,
  notDoneBy,
  orderBadge,
  prepOf,
  radiationWarnings,
  rupees,
  testNames,
  totalPrice,
} from '../lib/tests.js';
import { fillTests } from '../lib/doctorNotes.js';
import { ageProblem, patientDetails } from '../lib/profile.js';
import { PatientReads } from './LanguagePicker.jsx';
import { NotesBox } from './NotesBox.jsx';
import { OrderPage } from './OrderPage.jsx';
import { PrescriberForm } from './PrescriberForm.jsx';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const FIELD =
  'h-10 w-full rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const LABEL = 'text-[12.5px] font-medium text-ink';
const chosen = (on) => (on ? 'border-ink bg-active text-ink' : 'border-line bg-surface text-ink-secondary hover:border-line-strong');
const EMPTY = { patient_name: '', sex: '', tests: [], lab_id: null, within_days: 3, note: '' };
const ANY = 'any';

/** Choose tests, then a lab that does all of them. AI only sorts the doctor's own notes. */
export function TestOrderPanel({ intakeId, notes, onNotes, onPrescribe, onOpenReport, onChanged }) {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState(EMPTY); // lab_id: null (not chosen), 'any' or the id of a lab
  const [typed, setTyped] = useState('');
  const [accepted, setAccepted] = useState([]); // the exact warnings that were ticked
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState(false);
  const newId = useRef(crypto.randomUUID()); // one id for each new order
  const filled = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await api.startTestOrder(intakeId);
      setData(next);
      setProblem('');
      const details = patientDetails(next);
      if (!filled.current && details) {
        setForm((f) => ({ ...f, patient_name: details.name, sex: details.sex }));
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
  const waitingDraft = done.includes('tests') ? null : draft;
  useEffect(() => {
    if (waitingDraft) setForm((f) => fillTests(f, waitingDraft));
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
  const open = data.orders.find((o) => o.id === openId);
  if (open) {
    return (
      <OrderPage
        order={open}
        mine={open.mine}
        onClose={() => setOpenId(null)}
        onChanged={() => {
          load();
          onChanged();
        }}
        onOpenReport={onOpenReport}
      />
    );
  }
  if (!data.prescriber) return <PrescriberForm details={null} onSaved={load} />;

  const { labs } = data;
  const { tests } = form;
  const lab = labs.find((l) => l.id === form.lab_id);
  const has = (name) => tests.some((t) => t.name.toLowerCase() === name.toLowerCase());
  // Changing the tests keeps the lab only while it still does all of them.
  const setTests = (next) => {
    const keep = !lab || notDoneBy(lab, next).length === 0;
    setForm({ ...form, tests: next, lab_id: keep ? form.lab_id : null });
  };
  const toggle = (name) =>
    setTests(has(name) ? tests.filter((t) => t.name.toLowerCase() !== name.toLowerCase()) : [...tests, { name, prep: null }]);
  const addTyped = () => {
    const name = typed.trim().replace(/\s+/g, ' ');
    if (name.length >= 2 && !has(name)) setTests([...tests, { name, prep: null }]);
    setTyped('');
  };
  const warnings = radiationWarnings(tests.map((t) => t.name), data);
  const warningsRead = warnings.every((w) => accepted.includes(w));
  const waitingFor = (name) =>
    data.orders.find((o) => isOpen(o) && o.tests.some((t) => t.name.toLowerCase() === name.toLowerCase()));
  const missing = [
    !tests.length && 'Choose at least one test.',
    !form.lab_id && 'Choose where the patient should go.',
    form.within_days === null && 'Choose by when to do the tests.',
    form.patient_name.trim().length < 2 && "Write the patient's name.",
    !form.sex && "Choose the patient's sex.",
    !warningsRead && 'Read the warning first.',
  ].filter(Boolean);
  const medicinesInNotes = done.includes('prescription') ? [] : draft?.prescription.medicines || [];
  const whenOptions = WHEN.some(([days]) => days === form.within_days) || form.within_days === null
    ? WHEN
    : [...WHEN, [form.within_days, `Within ${form.within_days} days`]].sort((a, b) => a[0] - b[0]);

  const send = async () => {
    setBusy(true);
    try {
      const order = await api.sendTestOrder(intakeId, {
        order_id: newId.current,
        patient_name: form.patient_name,
        sex: form.sex,
        tests: tests.map((t) => ({ name: t.name, prep: prepOf(t, lab, labs).trim() })),
        lab_id: lab ? lab.id : null,
        within_days: form.within_days,
        note: form.note,
        accepted: warnings,
      });
      newId.current = crypto.randomUUID();
      setForm({ ...EMPTY, patient_name: form.patient_name, sex: form.sex });
      setAccepted([]);
      onNotes({ ...notes, done: [...done, 'tests'] });
      showToast(data.desk ? 'Ordered. Print it for the patient.' : 'Sent. The patient can see where to go.');
      await load();
      setOpenId(order.id);
      onChanged();
    } catch (err) {
      showToast(err.message || 'Could not send this order.', 'danger');
      load(); // a lab may have been changed
    }
    setBusy(false);
  };

  return (
    <>
      {data.not_seen && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">{data.not_seen}</p>
      )}
      {ageProblem(data) && (
        <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
          {ageProblem(data)}
        </p>
      )}
      <PatientReads language={data.profile?.language}>
        Where to go and by when are translated. A preparation such as “Only water for 8 hours” is too,
        but other words you type stay as you wrote them.
      </PatientReads>
      {!data.desk && (
        <NotesBox
          intakeId={intakeId}
          notes={notes}
          onNotes={onNotes}
          blocked={Boolean(data.not_seen)}
          replaces={tests.length > 0}
          missing={waitingDraft ? missing : []}
          optional={[]}
          other={
            medicinesInNotes.length > 0 && {
              text: `Your notes also have medicines: ${medicinesInNotes.map((m) => m.name).join(', ')}.`,
              label: 'Go to Prescription',
              onOpen: onPrescribe,
            }
          }
        />
      )}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Order tests for {data.patient}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            {data.age_years} years · “{data.main_concern.slice(0, 120)}”
          </p>
        </div>
        <div className="flex flex-col gap-6 p-6">
          <div className="flex flex-col gap-2.5">
            <span className={LABEL}>Tests</span>
            {labs.length === 0 && (
              <p className="text-[13px] text-warn">
                The clinic has no labs on its list yet. Add one on the Tests page, or type a test and choose “Any lab”.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {allTestNames(labs).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={has(name)}
                  onClick={() => toggle(name)}
                  className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition ${chosen(has(name))}`}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="flex max-w-[460px] gap-2">
              <input
                aria-label="Another test"
                placeholder="Another test"
                maxLength={80}
                className={FIELD}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTyped()}
              />
              <RollButton type="button" className={`${BUTTON} h-10`} disabled={typed.trim().length < 2} onClick={addTyped}>
                Add
              </RollButton>
            </div>
            {tests.map((test, index) => (
              <div key={test.name} className="flex flex-wrap items-center gap-2.5 rounded-lg border border-line bg-surface px-3.5 py-2.5">
                <span className="min-w-[140px] flex-1 break-words text-[13.5px] font-medium text-ink">
                  {test.name}
                  {waitingFor(test.name) && (
                    <span className="block text-[12px] font-normal text-warn">
                      Already ordered {dayLabel(waitingFor(test.name).ordered_day)}
                    </span>
                  )}
                </span>
                <input
                  aria-label={`How to prepare for ${test.name}`}
                  placeholder="How to prepare (optional)"
                  maxLength={200}
                  className={`${FIELD} min-w-[200px] flex-[2]`}
                  value={prepOf(test, lab, labs)}
                  onChange={(e) =>
                    setForm({ ...form, tests: tests.map((t, i) => (i === index ? { ...t, prep: e.target.value } : t)) })
                  }
                />
                <button
                  type="button"
                  aria-label={`Remove ${test.name}`}
                  onClick={() => toggle(test.name)}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-ink-secondary transition hover:bg-hover"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {warnings.length > 0 && (
            <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3.5 text-[13.5px] text-danger">
              <strong className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" />
                Check before you order
              </strong>
              <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={warningsRead}
                  onChange={(e) => setAccepted(e.target.checked ? warnings : [])}
                />
                I have read this and still want these tests.
              </label>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <span className={LABEL}>Where to go</span>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {labs.map((l) => {
                const lacks = notDoneBy(l, tests);
                const total = totalPrice(tests.map((t) => findTest(l, t.name)));
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={l.id === form.lab_id}
                    disabled={!tests.length || lacks.length > 0}
                    onClick={() => setForm({ ...form, lab_id: l.id })}
                    className={`cursor-pointer rounded-lg border px-4 py-3 text-left text-[12.5px] transition disabled:cursor-default disabled:opacity-60 ${chosen(l.id === form.lab_id)}`}
                  >
                    <span className="flex justify-between gap-3 text-[14px] font-medium text-ink">
                      <span className="min-w-0 break-words">{l.name}</span>
                      {!lacks.length && total !== null && <span className="tabular-nums">{rupees(total)}</span>}
                    </span>
                    <span className="block break-words">{l.address}</span>
                    {tests.length > 0 && lacks.length > 0 && (
                      <span className="mt-1 block font-medium text-warn">Does not do: {lacks.join(', ')}</span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={form.lab_id === ANY}
                disabled={!tests.length}
                onClick={() => setForm({ ...form, lab_id: ANY })}
                className={`cursor-pointer rounded-lg border px-4 py-3 text-left text-[12.5px] transition disabled:cursor-default disabled:opacity-60 ${chosen(form.lab_id === ANY)}`}
              >
                <span className="block text-[14px] font-medium text-ink">Any lab</span>
                The patient chooses where to go.
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="order_when" className={LABEL}>When</label>
              <select id="order_when" className={FIELD} value={form.within_days ?? ''} onChange={(e) => setForm({ ...form, within_days: Number(e.target.value) })}>
                {form.within_days === null && <option value="">Choose…</option>}
                {whenOptions.map(([days, label]) => (
                  <option key={days} value={days}>{label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="order_name" className={LABEL}>Patient&apos;s name (made-up)</label>
              <input id="order_name" className={FIELD} maxLength={80} value={form.patient_name} onChange={(e) => setForm({ ...form, patient_name: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="order_sex" className={LABEL}>Sex</label>
              <select id="order_sex" className={FIELD} value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })}>
                <option value="">Choose…</option>
                {Object.entries(SEX).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-4">
              <label htmlFor="order_note" className={LABEL}>Note for the patient and the lab (optional)</label>
              <input id="order_note" className={FIELD} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <RollButton
              type="button"
              disabled={busy || missing.length > 0 || Boolean(data.not_seen)}
              onClick={send}
              className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            >
              {data.desk ? 'Order these tests' : 'Send to the patient'}
            </RollButton>
            {missing.length > 0 && <span className="text-[12.5px] text-ink-secondary">{missing[0]}</span>}
          </div>
        </div>
      </section>

      {data.orders.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
          <h2 className="border-b border-line px-6 py-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">Earlier orders</h2>
          {data.orders.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setOpenId(row.id)}
              className="flex w-full cursor-pointer flex-wrap items-start gap-x-5 gap-y-1 border-b border-line px-6 py-3.5 text-left text-[13px] transition last:border-b-0 hover:bg-hover"
            >
              <span className="w-28 shrink-0 font-medium text-ink">{dayLabel(row.ordered_day)}</span>
              <span className="min-w-0 flex-1 break-words text-ink-secondary">{testNames(row)}</span>
              <span className={orderBadge(row, true).className}>{orderBadge(row, true).label}</span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}
