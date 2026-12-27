import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, FlaskConical, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { htmlLang, listDay, say } from '../lib/patientText.js';
import { isOpen, isToDo, orderBadge, testNames } from '../lib/tests.js';
import { TestReminders } from './TestReminders.jsx';
import { TestOrderSheet } from './TestOrderSheet.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // the doctor may order or cancel while this page is open
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover';

/** The tests this patient's doctors ordered: what, where, by when, and sending the result. */
export function MyTests({ onSendResult, onCount, lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      const orders = await api.myTestOrders();
      setRows(orders);
      onCount(orders);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [onCount]);
  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const warning = failed && (
    <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger print:hidden">
      {t(rows ? 'tests_stale' : 'tests_failed')}
    </p>
  );
  const order = rows?.find((r) => r.id === openId);
  if (order) {
    return (
      <>
        {warning}
        <div className="flex flex-wrap gap-2 print:hidden">
          <RollButton type="button" className={BUTTON} onClick={() => setOpenId(null)}>
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('tests_all')}
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            {t('print')}
          </RollButton>
          {isOpen(order) && (
            <RollButton
              type="button"
              onClick={() => onSendResult(order)}
              className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90"
            >
              {t(isToDo(order) ? 'send_result' : 'send_another')}
            </RollButton>
          )}
        </div>
        <TestOrderSheet order={order} lang={lang} />
      </>
    );
  }
  return (
    <>
      {warning}
      <TestReminders orders={rows} lang={lang} />
      <section lang={htmlLang(lang)} className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{t('tests_title')}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            {t('tests_note')}
          </p>
        </div>
        {rows?.length ? (
          rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setOpenId(row.id)}
              className="flex w-full cursor-pointer flex-wrap items-start gap-x-5 gap-y-1.5 border-b border-line px-6 py-4 text-left text-[13.5px] transition last:border-b-0 hover:bg-hover"
            >
              <span className="min-w-0 flex-1 break-words font-medium text-ink">
                {testNames(row)}
                <span className="block text-[12.5px] font-normal text-ink-secondary">
                  {row.lab ? row.lab.name : t('any_lab')} · {t('by_day', { day: listDay(lang, row.due_day) })} ·{' '}
                  {row.doctor.full_name}
                </span>
              </span>
              <span className={orderBadge(row, false).className}>{orderBadge(row, false, lang).label}</span>
            </button>
          ))
        ) : (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <FlaskConical className="h-5 w-5 text-ink-muted" />
            <p className="text-[13px] text-ink-secondary">
              {t(rows ? 'tests_none' : failed ? 'not_available' : 'loading')}
            </p>
          </div>
        )}
      </section>
    </>
  );
}
