import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { addDays, timeLabel } from '../lib/appointments.js';
import { isTomorrow, otherMedicines, patientDays } from '../lib/patientDays.js';
import { dayText, htmlLang, howToTakeLines, knownPhrase, listDay, say, typedText, urgentText } from '../lib/patientText.js';
import { todayText } from '../lib/profile.js';
import { dueText, patientPrepLines } from '../lib/reminders.js';
import { howToTake, lastVisitText, notices } from '../lib/summaryText.js';
import { testNames } from '../lib/tests.js';
import { ClinicIcon } from './ClinicIcon.jsx';
import { Loading } from './EmptyState.jsx';
import { FollowUpOffer } from './FollowUpOffer.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // the doctor may sign, order or cancel while this page is open
const FORMS_SHOWN = 3;
const PAPERS_SHOWN_DAYS = 30; // after that they are only under Discharge papers
const CARD = 'rounded-3xl border border-line bg-elevated p-5 md:p-6';
const CARD_TITLE = 'text-[17px] font-semibold tracking-[-0.015em]';
const LINK = 'cursor-pointer font-medium underline underline-offset-[3px] hover:no-underline';
const TONES = {
  danger: 'border-danger-line bg-danger-soft text-danger',
  warn: 'border-warn-line bg-warn-soft text-warn',
  next: 'border-action bg-action text-action-ink',
  plain: 'border-line bg-elevated text-ink',
};

/** One thing on the line: a time or a word on the left, what it is, and a button. */
function Event({ icon, tone = 'plain', label, title, button, children }) {
  return (
    <li className="relative">
      <span className="absolute -left-14 top-3 grid h-11 w-11 place-items-center rounded-full border-[3px] border-ink bg-elevated md:-left-16 md:h-12.5 md:w-12.5">
        <ClinicIcon name={icon} className="icon-small h-6 w-6" />
      </span>
      <div
        className={`grid items-center gap-x-5 gap-y-1.5 rounded-[20px] border px-5 py-4 ${TONES[tone]} ${
          label ? 'lg:grid-cols-[92px_minmax(0,1fr)_auto]' : 'lg:grid-cols-[minmax(0,1fr)_auto]'
        }`}
      >
        {label && <div className="font-semibold tabular-nums">{label}</div>}
        <div className={`min-w-0 break-words text-[15px] leading-relaxed ${tone === 'plain' ? 'text-ink-secondary' : ''}`}>
          {title && <h3 className={`text-[17px] font-semibold leading-snug ${tone === 'plain' ? 'text-ink' : ''}`}>{title}</h3>}
          {children}
        </div>
        {button && (
          <RollButton
            type="button"
            onClick={button.onClick}
            className="mt-1.5 h-10 cursor-pointer justify-self-start rounded-full border border-line bg-elevated px-4 text-[14px] font-semibold text-ink transition hover:bg-hover lg:mt-0"
          >
            {button.label}
          </RollButton>
        )}
      </div>
    </li>
  );
}

function FormEvent({ form, t, onOpen }) {
  const { token, status, arrived } = form.visit || { status: 'waiting' };
  const waiting = status === 'waiting';
  // An urgent patient must never read this as "wait for your turn".
  const callNow = form.escalated && waiting && !arrived;
  let line = token ? 'form_token' : 'form_no_token';
  if (callNow) line = 'form_call_now';
  else if (!waiting) line = 'form_with_doctor';
  else if (arrived) line = 'form_arrived';
  return (
    <Event
      icon={callNow ? 'alert' : 'checklist'}
      tone={callNow ? 'danger' : 'plain'}
      label={t(callNow ? 'form_urgent' : waiting && !arrived ? 'form_waiting' : 'form_now')}
      title={<span lang="">{form.main_concern}</span>}
      button={{ label: t('open'), onClick: onOpen }}
    >
      {t(line, { token })}
    </Event>
  );
}

function MedicineEvent({ time, medicines, lang, t }) {
  return (
    <Event icon="pill" label={timeLabel(time)}>
      <div className="flex flex-col gap-2">
        {medicines.map((m, index) => (
          <div key={index}>
            <h3 className="text-[17px] font-semibold leading-snug text-ink">{m.name} {m.strength}</h3>
            {[
              lang === 'en' ? m.dose : knownPhrase(lang, 'dose', m.dose) || t('dose_as_written', { text: m.dose }),
              m.food === 'any' ? '' : t(`food_${m.food}`),
              m.note ? typedText(lang, 'note', m.note) : '',
            ].filter(Boolean).join(' · ')}
          </div>
        ))}
      </div>
    </Event>
  );
}

function TestEvent({ order, today, lang, t, onOpen, onSendResult }) {
  const onLastDay = !order.late && order.due_day === today;
  return (
    <Event
      icon="tube"
      tone={order.late ? 'warn' : 'plain'}
      label={t(order.late ? 'late' : onLastDay || order.remind_day !== today ? 'last_day' : 'to_do')}
      title={testNames(order)}
      button={{ label: t('send_short'), onClick: onSendResult }}
    >
      {order.late || order.remind_day === today ? (
        <p>{dueText(order, lang)}</p>
      ) : (
        order.lab && <p>{t('where_to_go')}: {order.lab.name}</p>
      )}
      {patientPrepLines(order, lang).map((line) => <p key={line}>{line}</p>)}
      {order.reminder && (
        <p>
          <span className="font-medium">
            {t('reminder_from', { doctor: order.doctor.full_name, day: listDay(lang, order.reminded_day) })}
          </span>{' '}
          {lang !== 'en' && t('own_words')} <span lang="">{order.reminder}</span>
        </p>
      )}
      <button type="button" onClick={onOpen} className={LINK}>{t('open_tests')}</button>
    </Event>
  );
}

const VISIT_LINE = {
  requested: 'visit_asked',
  booked: 'visit_booked',
  form_sent: 'visit_form_sent',
  with_doctor: 'form_with_doctor',
};

function formState(form) {
  if (form.escalated || form.workflow_status === 'urgent_stopped') return ['form_urgent', TONES.danger];
  if (form.clinician_note) return ['form_answered', 'border-success-line bg-success-soft text-success'];
  if (['approved', 'rejected'].includes(form.workflow_status)) return ['form_read', 'border-line bg-subtle text-ink-secondary'];
  if (['failed', 'error'].includes(form.workflow_status)) return ['form_failed', TONES.danger];
  return ['form_waiting', TONES.warn];
}

function HealthForms({ forms, lang, t, onOpen }) {
  const [all, setAll] = useState(false);
  return (
    <section className={CARD}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 className={CARD_TITLE}>{t('forms_title')}</h2>
        {forms.length > FORMS_SHOWN && (
          <button type="button" onClick={() => setAll(!all)} className={`text-[14.5px] ${LINK}`}>
            {all ? t('see_fewer') : t('see_all', { n: forms.length })}
          </button>
        )}
      </div>
      {!forms.length && <p className="mt-2 text-[15px] text-ink-secondary">{t('forms_none')}</p>}
      {forms.slice(0, all ? undefined : FORMS_SHOWN).map((form) => {
        const [state, tone] = formState(form);
        return (
          <button
            key={form.id}
            type="button"
            onClick={() => onOpen(form.id)}
            className="group mt-3 flex w-full cursor-pointer items-center justify-between gap-4 border-t border-line-subtle pt-3 text-left"
          >
            <span className="min-w-0">
              <span lang="" className="block truncate font-semibold group-hover:underline">{form.main_concern}</span>
              <span className="text-[14px] text-ink-muted">
                {t('form_sent', { day: listDay(lang, dayOf(form.submitted_at)) })}
              </span>
            </span>
            <span className={`shrink-0 rounded-full border px-3 py-0.5 text-[13px] font-semibold ${tone}`}>{t(state)}</span>
          </button>
        );
      })}
    </section>
  );
}

const pad = (n) => String(n).padStart(2, '0');
function dayOf(at) {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** What is next for the patient, day by day, with the notes of the clinic beside it. */
export function PatientHome({ lang, onNav, onOpenForm, onSendResult, onVideo }) {
  const t = (key, values) => say(lang, key, values);
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    const results = await Promise.allSettled([
      api.mySummary(),
      api.listIntakes(),
      api.myTestOrders(),
      api.myAppointments(),
      api.myCheckups(),
      api.myPrescriptions(),
      api.myFollowUps(),
      api.myDischargePapers(),
    ]);
    const [summary, intakes, orders, visits, checkups, prescriptions, followUps, papers] = results.map((r) =>
      r.status === 'fulfilled' ? r.value : null,
    );
    // The urgent advice in the summary and the forms stay when they can't be refreshed. For the
    // others nothing is better than an old dose or a visit that was cancelled.
    setData((before) => ({
      today: todayText(),
      failed: results.some((r) => r.status === 'rejected'),
      summary: summary || before?.summary || null,
      intakes: intakes || before?.intakes || null,
      orders,
      visits,
      checkups,
      prescriptions,
      followUps,
      papers,
    }));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return <Loading card rows={4} label={t('loading')} />;

  const { today, summary } = data;
  // The offer with free times says the same and more, so the plain sentence is left out.
  const offered = data.followUps?.some((offer) => offer.doctor === summary?.follow_up?.doctor);
  const shown = summary && notices(offered ? { ...summary, follow_up: null } : summary, lang);
  const days = patientDays({ ...data, notices: shown }, today);
  const others = summary ? otherMedicines(summary.medicines, days) : [];
  const nextVisit = days.flatMap((d) => d.events).find((e) => e.kind === 'visit' && e.visit.status !== 'requested');
  const paper = data.papers?.find((row) => !row.cancelled && row.signed_day >= addDays(today, -PAPERS_SHOWN_DAYS));
  const lastVisit = summary && lastVisitText(summary, lang);
  const nothingYet =
    !data.failed && !lastVisit && !summary.clinic_note && !others.length && days.every((d) => !d.events.length);

  const dayTitle = (day) => {
    if (day === today) return t('day_today', { day: dayText(lang, day) });
    return isTomorrow(day, today) ? t('day_tomorrow', { day: dayText(lang, day) }) : dayText(lang, day);
  };

  const show = (event) => {
    const { key } = event;
    if (event.kind === 'form') return <FormEvent key={key} form={event.form} t={t} onOpen={() => onOpenForm(event.form.id)} />;
    if (event.kind === 'medicine') return <MedicineEvent key={key} time={event.time} medicines={event.medicines} lang={lang} t={t} />;
    if (event.kind === 'test') {
      return (
        <TestEvent
          key={key}
          order={event.order}
          today={today}
          lang={lang}
          t={t}
          onOpen={() => onNav('tests')}
          onSendResult={() => onSendResult(event.order)}
        />
      );
    }
    if (event.kind === 'follow_up') {
      return (
        <Event key={key} icon="calendar" title={t('back_title')}>
          <FollowUpOffer offer={event.offer} lang={lang} onBooked={load} onOtherTimes={() => onNav('appointments')} />
        </Event>
      );
    }
    if (event.kind === 'visit') {
      const { doctor, speciality, status, video, can_join: canJoin } = event.visit;
      return (
        <Event
          key={key}
          icon="general"
          tone={event === nextVisit ? 'next' : 'plain'}
          label={timeLabel(event.time)}
          title={doctor}
          button={
            canJoin
              ? { label: t('video_join_short'), onClick: () => onVideo(event.visit) }
              : { label: t('open'), onClick: () => onNav('appointments') }
          }
        >
          <span lang="en">{speciality}.</span> {t(VISIT_LINE[status], { token: event.visit.token })}
          {video && <p>{t(canJoin ? 'visit_video_open' : 'visit_video_soon')}</p>}
        </Event>
      );
    }
    if (event.kind === 'checkup') {
      const { name, prep } = event.checkup.package;
      return (
        <Event
          key={key}
          icon="cardiology"
          label={timeLabel(event.time)}
          title={name}
          button={{ label: t('open'), onClick: () => onNav('checkups') }}
        >
          <p>{t('checkup_booked')}</p>
          {prep && <p>{knownPhrase(lang, 'prep', prep) || <span lang="en">{prep}</span>}</p>}
        </Event>
      );
    }
    const { text, tone, tab, book } = event.notice;
    return (
      <Event
        key={key}
        icon={tone ? 'alert' : book ? 'calendar' : 'tube'}
        tone={tone}
        button={{ label: t(book ? 'book_short' : 'open'), onClick: () => onNav(tab) }}
      >
        <p className={tone ? 'font-medium' : ''}>{text}</p>
      </Event>
    );
  };

  return (
    <div lang={htmlLang(lang)} className="flex flex-col gap-5">
      {summary?.urgent_message && (
        <p role="alert" className="flex items-start gap-3 rounded-[20px] border border-danger-line bg-danger-soft px-5 py-4 text-[16px] font-medium text-danger">
          <AlertTriangle className="mt-1 h-5 w-5 shrink-0" />
          <span>
            {urgentText(lang, summary.urgent_message)}
            <span lang="en" className={lang === 'en' ? '' : 'mt-1.5 block font-normal'}>{summary.urgent_message}</span>
          </span>
        </p>
      )}
      {data.failed && (
        <p role="alert" className="rounded-[20px] border border-warn-line bg-warn-soft px-5 py-3.5 text-[15px] font-medium text-warn">
          {t('home_failed')}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-7 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <div
            className={`relative flex flex-col gap-5 pl-14 before:absolute before:bottom-8 before:left-[20.5px] before:top-4 before:w-[3px] before:rounded-full before:bg-ink md:pl-16 md:before:left-[23.5px] ${
              days.length === 1 && !days[0].events.length ? 'before:hidden' : ''
            }`}
          >
            {days.map(({ day, events }) => (
              <section key={day}>
                <h2 className="relative pb-3 pt-1 font-serif text-[clamp(24px,2.4vw,31px)] leading-tight tracking-[-0.02em] before:absolute before:-left-[41px] before:top-[0.55em] before:h-3.5 before:w-3.5 before:rounded-full before:bg-ink md:before:-left-[46px]">
                  {dayTitle(day)}
                </h2>
                {events.length ? (
                  <ol className="flex flex-col gap-3">{events.map(show)}</ol>
                ) : (
                  <p className="text-[15px] text-ink-secondary">
                    {t(nothingYet ? 'summary_empty' : 'day_free')}
                  </p>
                )}
                {events.some((e) => e.kind === 'medicine') && (
                  <p className="mt-3 text-[14px] text-ink-secondary">{t('today_medicines_note')}</p>
                )}
              </section>
            ))}
          </div>
          {data.intakes && <HealthForms forms={data.intakes} lang={lang} t={t} onOpen={onOpenForm} />}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <section className={CARD}>
            <h2 className={CARD_TITLE}>{t('need_title')}</h2>
            <div className="mt-3">
              {[
                ['general', 'need_unwell', 'intake'],
                ['calendar', 'need_doctor', 'appointments'],
                ['message', 'ask_title', 'assistant'],
                ['document', 'need_report', 'reports'],
              ].map(([icon, label, tab]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => onNav(tab)}
                  className="group flex min-h-15 w-full cursor-pointer items-center gap-4 border-t border-line-subtle py-2 text-left text-[16px] font-semibold"
                >
                  <ClinicIcon name={icon} className="h-8 w-8" />
                  <span className="min-w-0 flex-1 group-hover:underline">{t(label)}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-muted" />
                </button>
              ))}
            </div>
          </section>

          {paper && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>{t('discharge_ready')}</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-ink-secondary">
                {t('discharge_ready_about', { doctor: paper.doctor.full_name, day: listDay(lang, paper.signed_day) })}
              </p>
              <RollButton
                type="button"
                onClick={() => onNav('discharge')}
                className="mt-3 h-10 cursor-pointer rounded-full border border-line bg-elevated px-4 text-[14px] font-semibold text-ink transition hover:bg-hover"
              >
                {t('open')}
              </RollButton>
            </section>
          )}

          {summary?.clinic_note && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>{t('from_clinic', { day: listDay(lang, summary.clinic_note.day) })}</h2>
              {lang !== 'en' && <p className="mt-1 text-[14px] text-ink-muted">{t('own_words')}</p>}
              <p lang="" className="mt-3 whitespace-pre-wrap break-words font-serif text-[22px] leading-[1.38]">
                {summary.clinic_note.text}
              </p>
            </section>
          )}

          {summary?.approved && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>{t('approved_title')}</h2>
              <p className="mt-1 text-[14px] text-ink-muted">
                {t('approved_note', { doctor: summary.approved.doctor, day: listDay(lang, summary.approved.day) })}{' '}
                {lang !== 'en' && t('approved_language')}
              </p>
              {/* Not marked with a language: the doctor may have written it in any of them. */}
              <p lang="" className="mt-3 whitespace-pre-wrap break-words text-[15.5px] leading-relaxed">
                {summary.approved.text}
              </p>
            </section>
          )}

          {others.length > 0 && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>{t('other_medicines')}</h2>
              <ul className="mt-3 flex flex-col gap-3">
                {others.map((m, index) => (
                  <li key={index} className="break-words border-t border-line-subtle pt-3">
                    <span className="font-semibold">{m.name} {m.strength}</span>
                    {(lang === 'en' ? [howToTake(m)] : howToTakeLines(lang, m, m.from_day)).map((line) => (
                      <span key={line} className="block text-[14.5px] text-ink-secondary">{line}</span>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {lastVisit && (
            <section className={CARD}>
              <h2 className={CARD_TITLE}>{t('last_visit_title')}</h2>
              <p className="mt-2 break-words text-[15px] leading-relaxed text-ink-secondary">{lastVisit}</p>
            </section>
          )}
        </div>
      </div>
      <p className="text-[14px] text-ink-muted">{t('summary_note')}</p>
    </div>
  );
}
