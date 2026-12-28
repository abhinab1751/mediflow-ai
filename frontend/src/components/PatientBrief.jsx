import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import {
  briefAsText,
  deskFacts,
  noSignsText,
  reportLine,
  signText,
  startedText,
} from '../lib/brief.js';
import { pregnancyLine } from '../lib/handover.js';
import { AiSummary } from './AiSummary.jsx';
import { DoctorSummary } from './DoctorSummary.jsx';
import { ProfileFacts } from './ProfileFacts.jsx';
import { ageProblem } from '../lib/profile.js';
import { WARNING_LABEL } from '../lib/safety.js';
import { formatDate, formatShortDate } from '../lib/utils.js';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 15000; // the patient may add facts while the brief is open
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const MAIN_BUTTON =
  'h-9 cursor-pointer rounded-lg bg-action px-3.5 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50';
const STATUS_TEXT = { waiting: 'Waiting', with_doctor: 'With doctor', done: 'Done' };

function Part({ title, note, children }) {
  return (
    <section className="border-t border-line px-6 py-4 print:px-0 print:py-2.5">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {note && <p className="text-[12px] text-ink-muted">{note}</p>}
      <div className="mt-2 text-[13.5px] leading-relaxed text-ink">{children}</div>
    </section>
  );
}

function More({ shown, total, where }) {
  if (total <= shown) return null;
  return (
    <p className="mt-2 text-[12px] text-ink-muted">
      {total - shown} older not shown{where}.
    </p>
  );
}

export function PatientBrief({ intakeId, onMoved, onOpenSummary, onPrescribe, onOrderTests }) {
  const { showToast } = useToast();
  const [brief, setBrief] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setBrief(await api.patientBrief(intakeId));
      setProblem('');
    } catch (err) {
      // Consent withdrawn or not found: stop showing the facts. Otherwise keep them, with a warning.
      if ([403, 404, 409].includes(err.status)) setBrief(null);
      setProblem(err.message || 'Could not load the notes.');
    }
  }, [intakeId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const move = async (step) => {
    setBusy(true);
    try {
      await api.movePatient(intakeId, step);
    } catch (err) {
      showToast(err.message || 'Could not update this patient.', 'danger');
    }
    await Promise.all([load(), onMoved()]);
    setBusy(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(briefAsText(brief));
      showToast('Notes copied.');
    } catch {
      showToast('Could not copy the notes.', 'danger');
    }
  };

  const warning = problem && (
    <p
      role="alert"
      className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger"
    >
      {brief ? 'Could not refresh. These notes may be out of date.' : problem}
    </p>
  );
  if (!brief) return warning || <Loading card rows={5} />;

  const { note } = brief;
  return (
    <>
      {warning}
      <div className="flex flex-wrap justify-between gap-2 print:hidden">
        <div className="flex flex-wrap gap-2">
          <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={copy}>
            <Copy className="h-3.5 w-3.5" />
            Copy as text
          </RollButton>
          {brief.draft_id && (
            <RollButton type="button" className={BUTTON} onClick={() => onOpenSummary(brief.draft_id)}>
              {brief.draft_status === 'pending_review' ? 'Review AI summary' : 'Open AI summary'}
            </RollButton>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {brief.status === 'waiting' && (
            <RollButton
              type="button"
              className={MAIN_BUTTON}
              disabled={busy}
              onClick={() => move('call')}
            >
              Call in
            </RollButton>
          )}
          {brief.status !== 'waiting' && (
            <>
              <RollButton type="button" className={BUTTON} onClick={onPrescribe}>
                Prescription
              </RollButton>
              <RollButton type="button" className={BUTTON} onClick={onOrderTests}>
                Order tests
              </RollButton>
            </>
          )}
          {brief.status === 'with_doctor' && (
            <RollButton
              type="button"
              className={MAIN_BUTTON}
              disabled={busy}
              onClick={() => move('done')}
            >
              Finish the visit
            </RollButton>
          )}
        </div>
      </div>

      <article className="overflow-hidden rounded-2xl border border-line bg-elevated print:overflow-visible print:rounded-none print:border-0">
        <header
          className={`flex flex-wrap items-center gap-x-5 gap-y-2 border-l-4 px-6 py-4 print:px-3 print:py-2 ${
            brief.urgent ? 'border-l-danger bg-danger-soft' : 'border-l-transparent'
          }`}
        >
          <div>
            <div className="text-[11px] font-medium text-ink-muted">Token</div>
            <div className="text-[28px] font-semibold leading-tight tabular-nums text-ink">
              {brief.token ?? '–'}
            </div>
          </div>
          <div className="flex-1">
            <h2 className="text-[16px] font-semibold text-ink">
              {brief.patient} · {note.age_years} years
            </h2>
            <p className="text-[12.5px] text-ink-secondary">
              {STATUS_TEXT[brief.status]} · {brief.desk ? 'started' : 'form sent'} {formatDate(brief.submitted_at)}
            </p>
          </div>
          {brief.urgent && (
            <strong className="rounded-full border border-danger px-3 py-1 text-[12.5px] font-semibold text-danger">
              Urgent
            </strong>
          )}
        </header>

        <Part title="At a glance" note="Copied from MediFlow's records. No AI is used here.">
          <DoctorSummary record={brief.record} />
        </Part>

        {!brief.desk && (
          <div className="print:hidden">
            <Part
              title="AI summary"
              note="An AI draft. It can be wrong or miss something. Check it against the record."
            >
              <AiSummary
                intakeId={intakeId}
                summary={brief.ai_summary}
                urgent={brief.urgent}
                language={brief.profile?.language}
                onWritten={load}
              />
            </Part>
          </div>
        )}

        <Part title={brief.desk ? 'What is wrong' : "In the patient's own words"}>
          <p className="whitespace-pre-wrap break-words text-[16px]">“{note.patient_words}”</p>
          <p className="mt-1.5 text-[13px] text-ink-secondary">
            Started: {startedText(note)} · Pregnancy: {pregnancyLine(note)}
          </p>
        </Part>

        <Part title="Warning signs">
          {note.signs.length ? (
            <ul className="font-medium text-danger">
              {note.signs.map((sign) => (
                <li key={sign.sign}>{signText(sign)}</li>
              ))}
            </ul>
          ) : (
            <p className={brief.ai_check === 'unavailable' ? 'text-warn' : 'text-ink-secondary'}>
              {noSignsText(brief)}
            </p>
          )}
        </Part>

        {brief.profile && (
          <Part title="From the patient's profile" note="Written by the patient. Ask again before you prescribe.">
            {ageProblem({ ...note, profile: brief.profile }) && (
              <p className="mb-2 font-medium text-warn">
                The form says {note.age_years} years, but the profile says {brief.profile.age_years}.
                The form may be about someone else.
              </p>
            )}
            <ProfileFacts profile={brief.profile} />
          </Part>
        )}

        {brief.desk && (
          <Part title="Asked at the start of this visit" note="This patient has no MediFlow account.">
            <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2 print:grid-cols-2">
              {deskFacts(brief.desk).map(([label, value]) => (
                <div key={label} className="min-w-0 break-words">
                  <dt className="inline text-ink-muted">{label}: </dt>
                  <dd className={`inline whitespace-pre-line ${label === 'Allergies' && brief.desk.allergies ? 'font-semibold text-danger' : ''}`}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Part>
        )}

        <Part title="Worth asking" note="From what the form did not say.">
          <ul className="grid list-disc gap-x-8 pl-4 sm:grid-cols-2 print:grid-cols-2">
            {brief.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </Part>

        <Part
          title={`Reports (${brief.reports_total})`}
          note={brief.reports.length > 0 && 'Read automatically. Only results the report itself calls high, low or similar are marked. Check the original.'}
        >
          {brief.reports.length === 0 && <p className="text-ink-secondary">None sent.</p>}
          <ul className="flex flex-col gap-2.5">
            {brief.reports.map((report) => (
              <li key={report.report_id} className="break-words">
                <div className="font-medium">{reportLine(report)}</div>
                {report.safety_flags.length > 0 && (
                  <div className="font-medium text-danger">
                    Urgent wording:{' '}
                    {report.safety_flags.map((flag) => WARNING_LABEL[flag] || flag).join(', ')}
                  </div>
                )}
                {report.flagged_values.length > 0 && (
                  <div className="text-danger">Marked: {report.flagged_values.join(' · ')}</div>
                )}
                {report.flagged_text?.length > 0 && (
                  <div className="text-ink-secondary">
                    The report also says: {report.flagged_text.join(' ')}
                  </div>
                )}
                {report.medications.length > 0 && (
                  <div>Medicines: {report.medications.join(' · ')}</div>
                )}
                {report.patient_note && (
                  <div className="text-ink-secondary">Patient&apos;s note: “{report.patient_note}”</div>
                )}
              </li>
            ))}
          </ul>
          <More
            shown={brief.reports.length}
            total={brief.reports_total}
            where=". See the Reports page"
          />
        </Part>

        <Part title={`Past visits (${brief.past_visits_total})`}>
          {brief.past_visits.length === 0 && (
            <p className="text-ink-secondary">None in MediFlow.</p>
          )}
          <ul className="flex flex-col gap-2">
            {brief.past_visits.map((visit) => (
              <li key={visit.intake_id} className="break-words">
                <span className="text-ink-muted">{formatShortDate(visit.submitted_at)}</span>
                {visit.urgent && <span className="font-medium text-danger"> Urgent</span>}{' '}
                <span className="line-clamp-2">{visit.main_concern}</span>
                {visit.clinician_note && (
                  <span className="line-clamp-3 text-ink-secondary">
                    Clinic&apos;s note: {visit.clinician_note}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <More shown={brief.past_visits.length} total={brief.past_visits_total} where="" />
        </Part>

        <footer className="border-t border-line px-6 py-3 text-[12px] text-ink-muted print:px-0">
          Test version with made-up data. Not a diagnosis, and not checked by a clinician.
        </footer>
      </article>
    </>
  );
}
