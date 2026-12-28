import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { PACKAGES, PREGNANT_TEXT, checkupBadge, findPackage, hasXray, moneyText, whenText } from '../lib/checkups.js';
import { pickedCheckup } from '../lib/pickedTime.js';
import { openPaymentWindow } from '../lib/razorpay.js';
import { rupees } from '../lib/tests.js';
import { priceText } from '../lib/usePrices.js';
import { EmptyState } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';
import { TimePicker, findTime } from './TimePicker.jsx';

const REFRESH_MS = 30000; // the clinic may cancel while this page is open
const BUTTON =
  'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover disabled:cursor-default disabled:opacity-50';
const HEADING = 'text-[15px] font-semibold tracking-[-0.02em] text-ink';
const chosen = (on) =>
  on ? 'border-ink bg-active text-ink' : 'border-line bg-canvas text-ink-secondary hover:border-line-strong hover:text-ink';

function Row({ row, busy, onCancel, onPay }) {
  const [asking, setAsking] = useState(false);
  const badge = checkupBadge(row.status);
  return (
    <article className="flex flex-wrap items-start gap-x-5 gap-y-3 border-b border-line px-6 py-4 last:border-b-0">
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">{row.package.name}</span>
          <span className={badge.className}>
            {row.cancelled_by === 'clinic' ? 'Cancelled by the clinic' : badge.label}
          </span>
        </div>
        <p className="mt-0.5 text-[13px] text-ink-secondary">
          {whenText(row)} · {moneyText(row)}
        </p>
        {row.can_pay && (
          <p className="mt-1.5 text-[12.5px] text-ink-secondary">
            Pay online now, or at the clinic. This is a test version: no real money moves.
          </p>
        )}
        {row.status === 'booked' && !row.can_pay && !row.payment && (
          <p className="mt-1.5 text-[12.5px] text-ink-secondary">You pay at the clinic.</p>
        )}
        {row.payment === 'refund_due' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            Your refund could not be sent yet. We try again each time you open this page.
          </p>
        )}
        {row.payment === 'refunded' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            The full amount goes back the way you paid. Banks usually need 5 to 7 working days.
          </p>
        )}
        {row.status === 'booked' && <p className="mt-1.5 text-[12.5px] text-ink">{row.package.prep}</p>}
        {row.cancelled_by === 'clinic' && (
          <p className="mt-1.5 break-words text-[12.5px] text-ink">
            {row.clinic_reason ? `From the clinic: “${row.clinic_reason}”.` : 'The clinic gave no reason.'}{' '}
            You can book another morning.
          </p>
        )}
        {row.status === 'done' && (
          <p className="mt-1.5 text-[12.5px] text-ink">
            When you have your results, you can add them under Reports.
          </p>
        )}
      </div>
      {row.can_cancel && (
        <div className="flex flex-wrap gap-2">
          {row.can_pay && !asking && (
            <RollButton
              type="button"
              disabled={busy}
              onClick={() => onPay(row)}
              className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
            >
              Pay {rupees(row.package.price)}
            </RollButton>
          )}
          {asking && (
            <RollButton type="button" className={BUTTON} onClick={() => setAsking(false)}>
              Keep it
            </RollButton>
          )}
          <RollButton
            type="button"
            className={`${BUTTON} ${asking ? 'text-danger' : ''}`}
            disabled={busy}
            onClick={() => (asking ? onCancel(row) : setAsking(true))}
          >
            {!asking ? 'Cancel' : row.payment === 'paid' ? 'Yes, cancel and refund' : 'Yes, cancel'}
          </RollButton>
        </div>
      )}
    </article>
  );
}

/** The patient's check-ups, and booking a new one. */
export function MyCheckups({ consentGranted, onCount }) {
  const { showToast } = useToast();
  const [rows, setRows] = useState(null);
  const [days, setDays] = useState(null);
  const [prices, setPrices] = useState(null);
  const [failed, setFailed] = useState(false);
  // What was chosen on the open page, before signing in.
  const [key, setKey] = useState(() => findPackage(pickedCheckup.get()?.checkup)?.key || null);
  const [startsAt, setStartsAt] = useState(() => pickedCheckup.get()?.starts_at || null);
  const [maybePregnant, setMaybePregnant] = useState(null);
  const [busy, setBusy] = useState(false);
  const bookingId = useRef(crypto.randomUUID()); // stays the same until the booking is made

  const load = useCallback(async () => {
    try {
      const [mine, free, now] = await Promise.all([
        api.myCheckups(),
        api.checkupDays(),
        api.checkupPrices(),
      ]);
      setRows(mine);
      setDays(free);
      setPrices(now);
      onCount(mine);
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

  // A payment window that was closed too early, or a refund that did not go out: ask once.
  const checked = useRef(false);
  useEffect(() => {
    if (!rows || checked.current) return;
    checked.current = true;
    const open = rows.filter((r) => ['started', 'refund_due'].includes(r.payment));
    if (open.length) Promise.allSettled(open.map((r) => api.checkPayment(r.id))).then(load);
  }, [rows, load]);

  const pack = findPackage(key);
  const time = findTime(days, startsAt);
  const asks = pack && hasXray(pack);
  const open = rows?.some((r) => r.can_cancel);

  const book = async (e) => {
    e.preventDefault();
    if (busy || !time) return;
    setBusy(true);
    try {
      const row = await api.bookCheckup({
        booking_id: bookingId.current,
        package: key,
        starts_at: time.starts_at,
        maybe_pregnant: asks ? maybePregnant : null,
        price: prices[key], // the server refuses if it changed in the meantime
      });
      showToast(`Booked for ${whenText(row)}.`);
      bookingId.current = crypto.randomUUID();
      pickedCheckup.clear();
      setKey(null);
      setMaybePregnant(null);
    } catch (err) {
      showToast(err.message || 'Could not book this check-up.', 'danger');
    }
    setStartsAt(null);
    await load(); // also after a failure: the time may be full now
    setBusy(false);
  };

  const pay = async (row) => {
    setBusy(true);
    try {
      const order = await api.startPayment(row.id);
      let { paid } = order;
      if (!paid) {
        const done = await openPaymentWindow(order);
        // Also ask when the window was closed: the payment may have worked just before.
        const now = done ? await api.finishPayment(row.id, done) : await api.checkPayment(row.id);
        paid = now.payment === 'paid';
      }
      showToast(
        paid
          ? `${rupees(row.package.price)} paid. This was a test: no real money moved.`
          : 'Not paid. You can try again or pay at the clinic.',
      );
    } catch (err) {
      showToast(err.message || 'The payment did not work.', 'danger');
    }
    await load();
    setBusy(false);
  };

  const cancel = async (row) => {
    setBusy(true);
    try {
      const { payment } = await api.cancelCheckup(row.id);
      showToast(payment === 'refunded' ? 'Check-up cancelled and refund sent.' : 'Check-up cancelled.');
    } catch (err) {
      showToast(err.message || 'Could not cancel.', 'danger');
    }
    await load();
    setBusy(false);
  };

  const list = [...(rows || [])].sort(
    (a, b) => Number(b.can_cancel) - Number(a.can_cancel) || b.starts_at.localeCompare(a.starts_at),
  );
  return (
    <>
      {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          {rows ? 'Could not refresh. This list may be out of date.' : 'Your check-ups could not be loaded.'}
        </p>
      )}
      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <h2 className={`border-b border-line px-6 py-4 ${HEADING}`}>Your check-ups</h2>
        {list.length ? (
          list.map((row) => <Row key={row.id} row={row} busy={busy} onCancel={cancel} onPay={pay} />)
        ) : (
          <EmptyState
            loaded={Boolean(rows)}
            failed={failed}
            icon="cardiology"
            title="You have no check-ups yet"
            text="Choose one below when you want to know how your health is doing."
          />
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-line bg-elevated">
        <div className="border-b border-line px-6 py-4">
          <h2 className={HEADING}>Book a check-up</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-muted">
            A check-up is for people who feel well. If you feel ill, book a doctor. In an emergency, call 112.
          </p>
        </div>
        {!consentGranted ? (
          <p className="px-6 py-6 text-[13px] text-warn">
            To book, first give your consent under Privacy &amp; consent.
          </p>
        ) : open ? (
          <p className="px-6 py-6 text-[13px] text-ink-secondary">
            You already have a check-up booked. To change it, cancel it and book again.
          </p>
        ) : !days ? (
          <EmptyState loaded={false} failed={failed} />
        ) : (
          <form onSubmit={book} className="flex flex-col gap-5 p-6">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="group" aria-label="Package">
              {PACKAGES.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={p.key === key}
                  onClick={() => {
                    setKey(p.key);
                    setMaybePregnant(null);
                  }}
                  className={`cursor-pointer rounded-lg border px-4 py-3 text-left transition ${chosen(p.key === key)}`}
                >
                  <span className="flex justify-between gap-3 text-[14px] font-medium text-ink">
                    {p.name}
                    <span className="tabular-nums">{priceText(prices, p.key)}</span>
                  </span>
                  <span className="mt-1 block text-[12.5px] leading-[1.5]">{p.tests.join(', ')}</span>
                </button>
              ))}
            </div>
            {pack && (
              <>
                <div className="max-w-[560px]">
                  <span className="text-[12.5px] font-medium text-ink">Morning</span>
                  <TimePicker days={days} startsAt={startsAt} onPick={setStartsAt} />
                </div>
                {asks && (
                  <fieldset>
                    <legend className="text-[12.5px] font-medium text-ink">
                      This check-up has an X-ray. Could you be pregnant?
                    </legend>
                    <div className="mt-2 flex flex-wrap gap-5">
                      {[
                        [false, 'No, or it does not apply to me'],
                        [true, 'Yes, or I am not sure'],
                      ].map(([value, label]) => (
                        <label key={label} className="flex cursor-pointer items-center gap-2 text-[13px] text-ink">
                          <input
                            type="radio"
                            name="maybe_pregnant"
                            checked={maybePregnant === value}
                            onChange={() => setMaybePregnant(value)}
                            className="h-4 w-4"
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                {asks && maybePregnant && (
                  <p role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
                    {PREGNANT_TEXT}
                  </p>
                )}
                <p className="text-[12.5px] leading-[1.6] text-ink-secondary">
                  {pack.prep} If you take medicines or have diabetes, ask your doctor before you skip a
                  meal.
                </p>
                <div>
                  <RollButton
                    type="submit"
                    disabled={busy || !time || (asks && maybePregnant !== false)}
                    className="h-9 cursor-pointer rounded-lg bg-action px-4 text-[13px] font-medium text-action-ink transition hover:opacity-90 disabled:cursor-default disabled:opacity-50"
                  >
                    {time ? `Book ${whenText(time)}` : 'Choose a time'}
                  </RollButton>
                </div>
              </>
            )}
          </form>
        )}
      </section>
    </>
  );
}
