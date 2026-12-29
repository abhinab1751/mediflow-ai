import React, { useCallback, useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { useToast } from '../context/ToastContext.jsx';
import { FREQUENCY, SEX, howLong } from '../lib/prescription.js';
import { EMPTY_PAPER, TEST_STATE, WITHOUT_AI, missingOnPaper, stayDays } from '../lib/stays.js';
import { formatDate } from '../lib/utils.js';
import { DischargeSheet } from './DischargeSheet.jsx';
import { EmptyState } from './EmptyState.jsx';
import { LanguagePicker } from './LanguagePicker.jsx';
import { RollButton } from './RollButton.jsx';

const SHAPE =
  'inline-flex h-10.5 cursor-pointer items-center gap-2 rounded-full px-4.5 text-[14px] font-semibold transition disabled:cursor-default disabled:opacity-50';
const BUTTON = `${SHAPE} border border-line bg-elevated text-ink hover:bg-hover`;
const MAIN_BUTTON = `${SHAPE} bg-action text-action-ink hover:bg-action-hover`;
const CARD = 'rounded-3xl border border-line bg-elevated p-5 md:p-6';
const CARD_TITLE = 'text-[17px] font-semibold tracking-[-0.015em] text-ink';
const LABEL = 'text-[14px] font-medium text-ink';
const FIELD =
  'w-full rounded-xl border border-line bg-surface px-4 text-[15.5px] text-ink outline-none transition hover:border-line-strong focus:border-ink';
const LINE = `${FIELD} h-12`;
const TEXT = `${FIELD} resize-y py-3 leading-relaxed`;

function Notes({ stay, busy, run }) {
  const [text, setText] = useState('');
  const [noteId, setNoteId] = useState(() => crypto.randomUUID());
  const { notes } = stay.record;
  return (
    <section className={CARD}>
      <h2 className={CARD_TITLE}>Notes about the stay</h2>
      <p className="mt-1 text-[14.5px] text-ink-secondary">What was done and how the patient is. The draft of the papers is written from these.</p>
      <ul className="mt-3">
        {notes.map((note) => (
          <li key={note.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-line-subtle py-3">
            <span className="min-w-[200px] flex-1">
              <span className="block whitespace-pre-wrap break-words text-[15.5px] leading-relaxed text-ink">{note.text}</span>
              <span className="text-[13.5px] text-ink-muted">{dayLabel(note.day)}, {note.doctor}</span>
            </span>
            {note.mine && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.removeStayNote(stay.admission_id, note.id), 'The note is taken out.')}
                className="cursor-pointer text-[14px] font-medium text-ink-secondary underline underline-offset-[3px] hover:no-underline"
              >
                Take out
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        className="mt-2 flex flex-col items-start gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.addStayNote(stay.admission_id, noteId, text.trim()), 'Note saved.')) {
            setText('');
            setNoteId(crypto.randomUUID());
          }
        }}
      >
        <textarea
          aria-label="New note about the stay"
          rows={3}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Such as: Drip given for one day. No fever since the morning."
          className={TEXT}
        />
        <RollButton type="submit" className={BUTTON} disabled={busy || text.trim().length < 3}>Save the note</RollButton>
      </form>
    </section>
  );
}

/** What goes on the papers straight from the record. The doctor changes it where it comes from. */
function FromRecord({ record, intakeId, onOpenNotes }) {
  const { medicines, tests, next_visit: visit, follow_up: back } = record;
  const title = 'text-[14px] font-semibold text-ink';
  const nothing = (text) => <p className="text-[14.5px] text-ink-muted">{text}</p>;
  return (
    <section className={`${CARD} flex flex-col gap-4 text-[14.5px] leading-relaxed text-ink-secondary`}>
      <div>
        <h2 className={CARD_TITLE}>Goes on the papers by itself</h2>
        <p className="mt-1">Always copied from the record. No AI writes this part.</p>
      </div>
      <div>
        <h3 className={title}>Medicines to take at home</h3>
        {!medicines.length && nothing('None')}
        <ul className="flex flex-col gap-1.5">
          {medicines.map((m, index) => (
            <li key={index} className="break-words">
              <span className="font-medium text-ink">{m.name} {m.strength}</span>
              <span className="block">{m.dose}, {FREQUENCY[m.frequency].label.toLowerCase()} {howLong(m)}, from {dayLabel(m.from_day)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={title}>Tests</h3>
        {!tests.length && nothing('None')}
        <ul className="flex flex-col gap-1.5">
          {tests.map((test, index) => (
            <li key={index} className="break-words">
              <span className="font-medium text-ink">{test.names.join(', ')}</span>
              <span className={`block ${test.state === 'read' ? '' : 'font-medium text-warn'}`}>{TEST_STATE[test.state]}</span>
              {test.flagged.length > 0 && <span className="block">Marked in the report: {test.flagged.join('; ')}</span>}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className={title}>Next visit</h3>
        {visit && <p>{visit.doctor}, {dayLabel(visit.day)} at {timeLabel(visit.time)}{visit.status === 'requested' && ', not accepted yet'}</p>}
        {back && <p>Come back {back.days} {back.days === 1 ? 'day' : 'days'} after {dayLabel(back.from_day)}, to {back.doctor}</p>}
        {!visit && !back && nothing('None')}
      </div>
      {intakeId && (
        <RollButton type="button" className={`${BUTTON} self-start`} onClick={onOpenNotes}>Prescribe or order tests</RollButton>
      )}
    </section>
  );
}

function PaperForm({ stay, typed, busy, run, onOpenProfile }) {
  const { draft, prefilled } = stay;
  const [form, setForm] = useState(() => typed.current[stay.admission_id] || ({
    ...EMPTY_PAPER,
    ...prefilled,
    age_years: prefilled.age_years ?? '',
    no_allergies: false,
    ...(draft && !draft.outdated ? { course: draft.text, draft_id: draft.id } : {}),
  }));
  // Stays when the doctor opens the notes to prescribe something and then comes back.
  useEffect(() => {
    typed.current[stay.admission_id] = form;
  }, [typed, stay.admission_id, form]);
  const [paperId] = useState(() => crypto.randomUUID());
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState(false);
  const [offered, setOffered] = useState(null); // a new draft, while the doctor's own text stands there
  const [lastDraft, setLastDraft] = useState(draft?.id === form.draft_id ? draft?.text : null);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const missing = missingOnPaper(form);

  const take = (next) => {
    setForm((f) => ({ ...f, course: next.text, draft_id: next.id }));
    setLastDraft(next.text);
    setOffered(null);
  };
  const write = async () => {
    setAsking(true);
    const page = await run(() => api.draftDischarge(stay.admission_id));
    setAsking(false);
    if (!page) return;
    // Never throws away what the doctor has typed.
    if (form.course.trim() && form.course !== lastDraft) setOffered(page.draft);
    else take(page.draft);
  };
  const sign = async (e) => {
    e.preventDefault();
    setTried(true);
    if (missing.length) return;
    const done = await run(
      () => api.signDischarge(stay.admission_id, {
        ...form,
        paper_id: paperId,
        version: stay.version,
        age_years: Number(form.age_years),
        allergies: form.no_allergies ? '' : form.allergies,
      }),
      'Signed. The patient can see the papers now.',
    );
    if (done) delete typed.current[stay.admission_id];
  };
  const shown = draft && form.draft_id === draft.id ? draft : null;

  return (
    <form onSubmit={sign} className={`${CARD} flex flex-col gap-5`}>
      <div>
        <h2 className={CARD_TITLE}>Discharge papers</h2>
        <p className="mt-1 text-[14.5px] text-ink-secondary">The patient sees nothing until you sign.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="paper-course" className={LABEL}>What happened in the hospital</label>
          {(!draft || draft.outdated || draft.without_ai === 'unavailable') && (
            <RollButton type="button" className={BUTTON} disabled={busy} onClick={write}>
              {asking ? 'Writing…' : draft ? 'Write a new draft' : stay.no_ai ? 'Fill in from the record' : 'Write a draft with AI'}
            </RollButton>
          )}
        </div>
        {draft?.outdated && (
          <p className="text-[14.5px] font-medium text-warn">The record changed after the last draft. Write a new one, or check the text yourself.</p>
        )}
        {offered && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-subtle px-4 py-3">
            <p className="min-w-[200px] flex-1 text-[14.5px] text-ink">The new draft is ready. Your own text is still here.</p>
            <RollButton type="button" className={BUTTON} onClick={() => take(offered)}>Replace my text</RollButton>
            <RollButton type="button" className={BUTTON} onClick={() => setOffered(null)}>Keep my text</RollButton>
          </div>
        )}
        <textarea id="paper-course" rows={10} value={form.course} onChange={set('course')} className={TEXT} />
        {shown && (
          <p className="text-[13.5px] text-ink-muted">
            {shown.without_ai
              ? WITHOUT_AI[shown.without_ai]
              : `AI draft, written ${formatDate(shown.written_at)} by ${shown.model_id}. Read and correct every line.${
                  shown.own_words ? ` ${shown.own_words} of ${shown.facts} facts are in the record's own words, because the AI copied them, left them out or did not pass the checks.` : ''
                }`}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="paper-diagnosis" className={LABEL}>Diagnosis</label>
        <input id="paper-diagnosis" maxLength={300} value={form.diagnosis} onChange={set('diagnosis')} className={LINE} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="paper-condition" className={LABEL}>How is the patient now?</label>
        <input id="paper-condition" maxLength={200} value={form.condition} onChange={set('condition')} placeholder="Such as: No fever, eating and walking well" className={LINE} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="paper-advice" className={LABEL}>Advice for at home (optional)</label>
        <textarea id="paper-advice" rows={3} maxLength={1000} value={form.advice} onChange={set('advice')} className={TEXT} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_96px_150px]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="paper-name" className={LABEL}>Patient&apos;s name</label>
          <input id="paper-name" maxLength={80} value={form.patient_name} onChange={set('patient_name')} className={LINE} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="paper-age" className={LABEL}>Age</label>
          <input id="paper-age" type="number" min={0} max={120} value={form.age_years} onChange={set('age_years')} className={LINE} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="paper-sex" className={LABEL}>Sex</label>
          <select id="paper-sex" value={form.sex} onChange={set('sex')} className={LINE}>
            <option value="">Choose</option>
            {Object.entries(SEX).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="paper-allergies" className={LABEL}>Allergies</label>
        <input
          id="paper-allergies"
          maxLength={200}
          disabled={form.no_allergies}
          value={form.no_allergies ? '' : form.allergies}
          onChange={set('allergies')}
          className={`${LINE} disabled:opacity-50`}
        />
        <label className="flex items-center gap-2.5 text-[14.5px] text-ink">
          <input type="checkbox" checked={form.no_allergies} onChange={(e) => setForm({ ...form, no_allergies: e.target.checked })} className="h-4.5 w-4.5" />
          I asked, and there are no known allergies
        </label>
      </div>
      {!stay.has_details && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn-line bg-warn-soft px-4 py-3">
          <p className="min-w-[200px] flex-1 text-[14.5px] text-warn">Save your registration number and signature first. They are printed on the papers.</p>
          <RollButton type="button" className={BUTTON} onClick={onOpenProfile}>Open your profile</RollButton>
        </div>
      )}
      {tried && missing.length > 0 && (
        <ul role="alert" className="list-disc pl-5 text-[14.5px] font-medium text-danger">
          {missing.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      <RollButton type="submit" className={`${MAIN_BUTTON} self-start`} disabled={busy || !stay.has_details}>
        Sign and show to the patient
      </RollButton>
    </form>
  );
}

function SignedPaper({ stay, page, busy, run }) {
  const [reason, setReason] = useState(null); // null: not cancelling
  const [lang, setLang] = useState('en');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Print
        </RollButton>
        {!page.cancelled && reason === null && (
          <RollButton type="button" className={BUTTON} onClick={() => setReason('')}>Cancel these papers</RollButton>
        )}
        <LanguagePicker lang={lang} onPick={setLang} label="Also print it for the patient in" />
      </div>
      {reason !== null && !page.cancelled && (
        <form
          className="flex flex-wrap items-end gap-3 rounded-[20px] border border-warn-line bg-warn-soft px-5 py-4 print:hidden"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => api.cancelDischarge(stay.admission_id, page.id, reason.trim()), 'Cancelled. The patient can see this.');
          }}
        >
          <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
            <label htmlFor="paper-reason" className={LABEL}>Why? The patient reads this.</label>
            <input id="paper-reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={LINE} />
          </div>
          <RollButton type="button" className={BUTTON} onClick={() => setReason(null)}>Go back</RollButton>
          <RollButton type="submit" className={MAIN_BUTTON} disabled={busy || reason.trim().length < 3}>Cancel the papers</RollButton>
        </form>
      )}
      <DischargeSheet page={page} lang={lang} />
    </>
  );
}

/** One hospital stay for the doctor: notes, the draft of the papers, and signing them.
    typed: a ref with what was typed on unsigned papers, by stay. */
export function StayPage({ admissionId, typed, onOpenNotes, onOpenProfile, onChanged }) {
  const { showToast } = useToast();
  const [stay, setStay] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setStay(await api.openStay(admissionId));
      setProblem('');
    } catch (err) {
      setProblem(err.message || 'This stay could not be loaded.');
    }
  }, [admissionId]);
  useEffect(() => {
    load();
  }, [load]);

  /** Runs one step. Returns the new page, or null when it did not work. */
  const run = async (work, message) => {
    setBusy(true);
    let next = null;
    try {
      next = await work();
      setStay(next);
      if (message) showToast(message);
      onChanged();
    } catch (err) {
      showToast(err.message || 'This did not work.', 'danger');
      if (err.status === 409) await load(); // the record changed. What the doctor typed stays
    }
    setBusy(false);
    return next;
  };

  if (!stay) return <EmptyState card loaded={false} failed={Boolean(problem)} failedText={problem} />;
  const signed = stay.papers.find((page) => !page.cancelled);
  const old = stay.papers.filter((page) => page.cancelled);
  return (
    <>
      <div className="print:hidden">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{stay.patient}</h2>
        <p className="mt-0.5 text-[15px] text-ink-secondary">
          Bed {stay.bed}, {stay.ward} · {stayDays(stay)} · {stay.doctor}
        </p>
      </div>
      {problem && (
        <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger">{problem}</p>
      )}
      {signed ? (
        <SignedPaper key={signed.id} stay={stay} page={signed} busy={busy} run={run} />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] print:hidden">
          <div className="flex min-w-0 flex-col gap-5">
            <Notes stay={stay} busy={busy} run={run} />
            <PaperForm stay={stay} typed={typed} busy={busy} run={run} onOpenProfile={onOpenProfile} />
          </div>
          <div className="flex min-w-0 flex-col gap-5">
            {stay.to_check.length > 0 && (
              <section className="rounded-3xl border border-warn-line bg-warn-soft p-5 text-warn md:p-6">
                <h2 className="text-[17px] font-semibold tracking-[-0.015em]">Before the patient goes home</h2>
                <ul className="mt-2 flex list-disc flex-col gap-2 pl-4.5 text-[14.5px] leading-relaxed">
                  {stay.to_check.map((line) => <li key={line} className="break-words">{line}</li>)}
                </ul>
              </section>
            )}
            <FromRecord record={stay.record} intakeId={stay.intake_id} onOpenNotes={() => onOpenNotes(stay.intake_id)} />
          </div>
        </div>
      )}
      {old.length > 0 && (
        <details className="print:hidden">
          <summary className="cursor-pointer text-[15px] font-medium text-ink">Cancelled papers of this stay ({old.length})</summary>
          <div className="mt-3 flex flex-col gap-4">{old.map((page) => <DischargeSheet key={page.id} page={page} />)}</div>
        </details>
      )}
    </>
  );
}
