import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { htmlLang, listDay, say } from '../lib/patientText.js';
import { DischargeSheet } from './DischargeSheet.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // a doctor may sign or cancel while this page is open
const BUTTON =
  'inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-elevated px-4 text-[14px] font-semibold text-ink transition hover:bg-hover';

/** The patient's own discharge papers, after a doctor has signed them. */
export function MyDischargePapers({ lang = 'en' }) {
  const t = (key, values) => say(lang, key, values);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.myDischargePapers());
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

  const warning = failed && rows && (
    <p role="alert" className="rounded-[20px] border border-danger-line bg-danger-soft px-5 py-3.5 text-[15px] font-medium text-danger print:hidden">
      {t('discharge_stale')}
    </p>
  );
  const page = rows?.find((row) => row.id === openId);
  if (page) {
    return (
      <>
        {warning}
        <div className="flex flex-wrap gap-2 print:hidden">
          <RollButton type="button" className={BUTTON} onClick={() => setOpenId(null)}>
            <ArrowLeft className="h-4 w-4" />
            {t('discharge_all')}
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            {t('print')}
          </RollButton>
        </div>
        <DischargeSheet page={page} lang={lang} />
      </>
    );
  }
  return (
    <>
      {warning}
      <section lang={htmlLang(lang)} className="overflow-hidden rounded-3xl border border-line bg-elevated">
        <p className="border-b border-line px-6 py-4 text-[15px] text-ink-secondary">{t('discharge_note')}</p>
        {rows?.length ? (
          rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setOpenId(row.id)}
              className="flex w-full cursor-pointer flex-wrap items-baseline gap-x-5 gap-y-1 border-b border-line px-6 py-4 text-left transition last:border-b-0 hover:bg-hover"
            >
              <span className="min-w-28 shrink-0 text-[15px] font-semibold text-ink">{listDay(lang, row.signed_day)}</span>
              <span lang="" className="min-w-0 flex-1 break-words text-[15px] text-ink">
                {row.diagnosis}
                <span className="block text-[14px] text-ink-secondary">{row.doctor.full_name}</span>
              </span>
              {row.cancelled && <span className="text-[14px] font-semibold text-danger">{t('cancelled_do_not_use')}</span>}
            </button>
          ))
        ) : (
          <EmptyState
            loaded={Boolean(rows)}
            failed={failed}
            icon="document"
            title={t('discharge_none')}
            text={t('discharge_none_about')}
            loadingText={t('loading')}
            failedText={t('not_available')}
          />
        )}
      </section>
    </>
  );
}
