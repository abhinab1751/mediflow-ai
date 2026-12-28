import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { htmlLang, listDay, say } from '../lib/patientText.js';
import { PrescriptionSheet } from './PrescriptionSheet.jsx';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';

const REFRESH_MS = 30000; // the doctor may sign or cancel while this page is open
const BUTTON =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover';

/** The patient's own signed prescriptions. */
export function MyPrescriptions({ lang = 'en' }) {
  const t = (key) => say(lang, key);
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
      {t(rows ? 'prescriptions_stale' : 'prescriptions_failed')}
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
            {t('prescriptions_all')}
          </RollButton>
          <RollButton type="button" className={BUTTON} onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            {t('print')}
          </RollButton>
        </div>
        <PrescriptionSheet page={page} lang={lang} />
      </>
    );
  }
  return (
    <>
      {warning}
      <section lang={htmlLang(lang)} className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{t('prescriptions_title')}</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">{t('prescriptions_note')}</p>
        </div>
        {rows?.length ? (
          rows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setOpenId(row.id)}
              className="flex w-full cursor-pointer flex-wrap gap-x-5 gap-y-1 border-b border-line px-6 py-4 text-left transition last:border-b-0 hover:bg-hover"
            >
              <span className="min-w-28 shrink-0 text-[13.5px] font-medium text-ink">{listDay(lang, row.signed_day)}</span>
              <span className="min-w-0 flex-1 break-words text-[13.5px] text-ink">
                {row.medicines.map((m) => `${m.name} ${m.strength}`).join(', ')}
                <span className="block text-[12.5px] text-ink-secondary">{row.doctor.full_name}</span>
              </span>
              {row.cancelled && (
                <span className="text-[13px] font-semibold text-danger">{t('cancelled_do_not_use')}</span>
              )}
            </button>
          ))
        ) : (
          <EmptyState
            loaded={Boolean(rows)}
            failed={failed}
            icon="pill"
            title={t('prescriptions_none')}
            text={t('prescriptions_none_about')}
            loadingText={t('loading')}
            failedText={t('not_available')}
          />
        )}
      </section>
    </>
  );
}
