import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatDate } from '../lib/utils.js';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 10000;
const FIRST_TRIES = 4; // the note is saved just after the alert is shown
const INPUT =
  'h-10 rounded-lg border border-line bg-surface px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink';

const STATUS_TEXT = {
  waiting: () => 'Your note was sent to the demo hospital screen. Nobody has opened it yet.',
  seen: (h) => `The demo hospital marked your note as seen on ${formatDate(h.seen_at)}.`,
  arrived: (h) => `The demo hospital marked you as arrived on ${formatDate(h.arrived_at)}.`,
};

export function HandoverStatus({ intakeId, onArrived }) {
  const { showToast } = useToast();
  const [handover, setHandover] = useState(null);
  const [problem, setProblem] = useState('');
  const [stage, setStage] = useState('');
  const [started, setStarted] = useState('');

  useEffect(() => {
    let active = true;
    let timer;
    let tries = 0;
    setHandover(null);
    setProblem('');
    const load = async () => {
      tries += 1;
      let wait = REFRESH_MS;
      try {
        const next = await api.getHandover(intakeId);
        if (!active) return;
        setHandover(next);
        setProblem('');
        if (next.status === 'arrived') onArrived?.(intakeId);
      } catch (err) {
        if (!active) return;
        if (tries < FIRST_TRIES) wait = 700;
        else if (err.status === 404) {
          setProblem('No note was sent to the hospital for this message.');
          return;
        } else setProblem('Could not check your note. Its status may be out of date.');
      }
      timer = setTimeout(load, wait);
    };
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [intakeId, onArrived]);

  const status = handover?.note.pregnancy_status;
  const stageField = { pregnant: 'weeks_pregnant', after_birth: 'days_since_birth' }[status];

  const save = async (e) => {
    e.preventDefault();
    const facts = {};
    if (stageField && stage !== '') facts[stageField] = Number(stage);
    if (started.trim()) facts.started = started.trim();
    if (!Object.keys(facts).length) return;
    try {
      setHandover(await api.addHandoverFacts(intakeId, facts));
      setStage('');
      setStarted('');
      showToast('Added to your note.');
    } catch (err) {
      showToast(err.message || 'Could not add this to your note.', 'danger');
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
      <div className="border-b border-line px-6 py-4">
        <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">
          Note to the hospital
        </h2>
        {handover?.status !== 'arrived' && (
          <p className="mt-0.5 text-[12.5px] font-medium text-danger">
            Get help now. Do not wait for a reply here.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-4 p-6 text-[13px]">
        <p role="status" className="text-ink">
          {handover ? STATUS_TEXT[handover.status](handover) : problem || 'Sending your note…'}
        </p>
        {handover && problem && <p className="text-danger">{problem}</p>}
        {handover && handover.status !== 'arrived' && (
          <form onSubmit={save} className="flex flex-col gap-3">
            <p className="text-ink-secondary">
              If someone is with you, they can add these facts. You can skip this.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {stageField && (
                <label className="flex flex-col gap-1.5 text-[12.5px] font-medium text-ink">
                  {status === 'pregnant' ? 'Weeks pregnant' : 'Days since the birth'}
                  <input
                    type="number"
                    min={status === 'pregnant' ? 1 : 0}
                    max={status === 'pregnant' ? 45 : 365}
                    value={stage}
                    onChange={(e) => setStage(e.target.value)}
                    placeholder={
                      handover.note[stageField] == null
                        ? 'Not known'
                        : `Saved: ${handover.note[stageField]}`
                    }
                    className={INPUT}
                  />
                </label>
              )}
              <label className="flex flex-col gap-1.5 text-[12.5px] font-medium text-ink">
                When did it start?
                <input
                  type="text"
                  maxLength={120}
                  value={started}
                  onChange={(e) => setStarted(e.target.value)}
                  placeholder={
                    handover.note.started ? `Saved: ${handover.note.started}` : 'e.g. today at 9 AM'
                  }
                  className={INPUT}
                />
              </label>
            </div>
            <RollButton
              type="submit"
              className="h-9 cursor-pointer self-start rounded-lg border border-line bg-elevated px-4 text-[12.5px] font-medium text-ink transition hover:bg-hover"
            >
              Add to the note
            </RollButton>
          </form>
        )}
      </div>
    </section>
  );
}
