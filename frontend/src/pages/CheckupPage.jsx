import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check } from 'lucide-react';
import { Fact } from '../components/DoctorCard.jsx';
import { PageTitle, PublicLayout, ServerNotice } from '../components/PublicLayout.jsx';
import { RollButton } from '../components/RollButton.jsx';
import { TimePicker, findTime } from '../components/TimePicker.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { ROLE_NAMES } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { findPackage, hasXray, whenText } from '../lib/checkups.js';
import { priceText, usePrices } from '../lib/usePrices.js';
import { pickedCheckup } from '../lib/pickedTime.js';

/** One package: what is in it, how to prepare, and the free mornings. */
export function CheckupPage() {
  const { key } = useParams();
  const pack = findPackage(key);
  const { session } = useAuth();
  const prices = usePrices();
  const navigate = useNavigate();
  const [days, setDays] = useState(null);
  const [failed, setFailed] = useState(false);
  const [startsAt, setStartsAt] = useState(null);
  const time = findTime(days, startsAt);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setDays(await api.checkupDays());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!pack) return <Navigate to="/checkups" replace />;

  const book = () => {
    pickedCheckup.save(pack.key, time.starts_at);
    navigate(session ? '/patient' : '/auth?role=patient');
  };
  return (
    <PublicLayout title={pack.name}>
      <Link
        to="/checkups"
        className="mb-5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        All check-ups
      </Link>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_380px]">
        <section className="flex flex-col gap-6 rounded-2xl border border-line bg-elevated p-6 sm:p-8">
          <div>
            <PageTitle about={pack.about}>{pack.name}</PageTitle>
            <p className="mt-4 font-serif text-[34px] leading-none tracking-[-0.025em] text-ink">
              {priceText(prices, pack.key)}
            </p>
            <p className="mt-1.5 text-[13px] text-ink-muted">Example price. You pay after you book.</p>
          </div>
          <Fact label="What is in it">
            <ul className="grid grid-cols-1 gap-2 text-[14.5px] text-ink sm:grid-cols-2">
              {pack.tests.map((name) => (
                <li key={name} className="flex items-start gap-2.5">
                  <Check className="mt-1 h-3.5 w-3.5 shrink-0" />
                  {name}
                </li>
              ))}
            </ul>
          </Fact>
          <Fact label="How to prepare">
            <span className="text-[14.5px] leading-[1.6] text-ink">
              {pack.prep} If you take medicines or have diabetes, ask your doctor before you skip a meal.
            </span>
          </Fact>
          {hasXray(pack) && (
            <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13.5px] text-warn">
              This check-up has an X-ray. If you are or could be pregnant, do not book it. See a doctor
              first.
            </p>
          )}
        </section>
        <section className="rounded-2xl border border-line bg-elevated p-6">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Pick a morning</h2>
          {!days ? (
            <ServerNotice failed={failed} onRetry={load} what="The free times" />
          ) : (
            <>
              <TimePicker days={days} startsAt={startsAt} onPick={setStartsAt} />
              {session && session.role !== 'patient' ? (
                <p className="mt-4 text-[13px] text-ink-secondary">
                  You are signed in as {ROLE_NAMES[session.role]}. Only patients can book.
                </p>
              ) : (
                <>
                  <RollButton
                    type="button"
                    disabled={!time}
                    onClick={book}
                    className="mt-4 inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-action text-[14px] font-medium text-action-ink transition hover:bg-action-hover disabled:cursor-default disabled:opacity-50"
                  >
                    {time ? `Book ${whenText(time)}` : 'Choose a time'}
                  </RollButton>
                  <p className="mt-3 text-[12.5px] leading-[1.55] text-ink-muted">
                    {session ? 'Next, check and confirm.' : 'Next, sign in and confirm.'} The time is
                    not held until then.
                  </p>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </PublicLayout>
  );
}
