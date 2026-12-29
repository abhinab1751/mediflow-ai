import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BookingCard } from '../components/BookingCard.jsx';
import { BrandMark } from '../components/BrandMark.jsx';
import { ClinicIcon } from '../components/ClinicIcon.jsx';
import { DepartmentCards } from '../components/DepartmentCards.jsx';
import { DoctorPhoto } from '../components/DoctorCard.jsx';
import { PublicLinks } from '../components/PublicLayout.jsx';
import { RollButton } from '../components/RollButton.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import wardDay from '../assets/ward-day.webp';
import wardNight from '../assets/ward-night.webp';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { dayLabel, timeLabel } from '../lib/appointments.js';
import { homeFor } from '../lib/auth.js';
import { PACKAGES } from '../lib/checkups.js';
import { languageList, nextDay } from '../lib/departments.js';
import { useDoctors } from '../lib/useDoctors.js';
import { priceText, usePrices } from '../lib/usePrices.js';

const WRAP = 'mx-auto w-full max-w-[1200px] px-6';
const SECTION = `${WRAP} py-16 md:py-24`;
const BIG =
  'inline-flex h-[50px] cursor-pointer items-center justify-center rounded-full px-6 text-[15.5px] font-semibold transition';
const MAIN = `${BIG} bg-action text-action-ink hover:bg-action-hover`;
const SECOND = `${BIG} border border-line bg-elevated text-ink hover:bg-hover`;

const DEMOS = [
  ['patient', 'Patient'],
  ['clinician', 'Doctor'],
  ['reception', 'Reception'],
  ['admin', 'Admin'],
];

const SAFETY = [
  [
    'message',
    'Urgent words never wait for AI',
    'Fixed safety rules read every message first. If something sounds urgent, the patient sees emergency advice at once.',
  ],
  [
    'checklist',
    'Every sentence is checked',
    'The AI’s summary is compared with the patient’s record. A sentence that does not pass is left out, and the doctor is told.',
  ],
  [
    'shield',
    'A doctor decides',
    'The AI never diagnoses or prescribes. A patient reads an AI summary only after a doctor has approved it.',
  ],
];

function Heading({ children, className = '' }) {
  return (
    <h2
      className={`text-balance font-serif text-[clamp(2.1rem,3.9vw,3.4rem)] font-normal leading-[1.05] tracking-[-0.028em] text-ink ${className}`}
    >
      {children}
    </h2>
  );
}

/** Up to four doctors with the earliest free times, each from another department. */
function soonest(doctors) {
  const start = (doctor) => nextDay(doctor).times[0].starts_at;
  const departments = new Set();
  return doctors
    .filter(nextDay)
    .sort((a, b) => Date.parse(start(a)) - Date.parse(start(b)))
    .filter(({ department }) => !departments.has(department) && departments.add(department))
    .slice(0, 4);
}

function SoonDoctors({ doctors }) {
  return (
    <section className={`${WRAP} pb-16 md:pb-24`}>
      <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
        <Heading>Doctors you can see soon</Heading>
        <RollButton as={Link} to="/doctors" className={SECOND}>
          See all doctors
        </RollButton>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {doctors.map((doctor) => {
          const next = nextDay(doctor);
          return (
            <Link
              key={doctor.doctor_id}
              to={`/doctors/${doctor.doctor_id}`}
              className="flex flex-col gap-4 rounded-3xl border border-line bg-elevated p-6 transition hover:border-line-strong hover:bg-hover"
            >
              <DoctorPhoto doctor={doctor} className="h-16 w-16" />
              <span className="flex min-w-0 flex-col break-words">
                <span className="text-[18px] font-semibold tracking-[-0.015em] text-ink">{doctor.name}</span>
                <span className="text-[15px] text-ink-secondary">{doctor.speciality}</span>
                <span className="text-[14px] text-ink-secondary">{languageList(doctor.languages).join(', ')}</span>
              </span>
              <span className="mt-auto flex flex-col border-t border-line pt-4 text-[14.5px]">
                <span className="text-ink-secondary">Next free</span>
                <span className="font-semibold text-ink">
                  {dayLabel(next.day)}, {timeLabel(next.times[0].time)}
                </span>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Checkups() {
  const prices = usePrices();
  return (
    <section className="bg-hover">
      <div className={`${SECTION} grid gap-10 md:grid-cols-[0.85fr_1.15fr] md:gap-16`}>
        <div className="flex flex-col items-start gap-5">
          <Heading>Check up before anything hurts</Heading>
          <p className="max-w-[420px] text-[16px] leading-[1.6] text-ink-secondary">
            Every test and the price are shown before you book. You pay after you book. These are example
            tests and prices.
          </p>
          <RollButton as={Link} to="/checkups" className={MAIN}>
            Compare check-ups
          </RollButton>
        </div>
        <div className="border-t border-line-strong">
          {PACKAGES.map((pack) => (
            <Link
              key={pack.key}
              to={`/checkups/${pack.key}`}
              className="group flex items-start justify-between gap-6 border-b border-line-strong py-5"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-[18px] font-semibold tracking-[-0.015em] text-ink underline-offset-4 group-hover:underline">
                  {pack.name}
                </span>
                <span className="text-[15px] text-ink-secondary">{pack.about}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className={prices === 'failed' ? 'text-[15px] text-ink' : 'font-serif text-[26px] leading-none text-ink'}>
                  {priceText(prices, pack.key)}
                </span>
                <span className="text-[15px] text-ink-secondary">{pack.tests.length} tests</span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Wards() {
  const { isDark } = useTheme();
  return (
    <section className={`${SECTION} grid items-center gap-9 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
      <div className="flex flex-col items-start gap-5">
        <Heading>Walk through the wards</Heading>
        <p className="max-w-[420px] text-[16px] leading-[1.6] text-ink-secondary">
          Look around our hospital in 3D and see which beds are free right now. A closed curtain means
          that the bed is taken, and you never see who is in it.
        </p>
        <RollButton as={Link} to="/beds" className={MAIN}>
          Walk in
        </RollButton>
      </div>
      <Link to="/beds" aria-hidden="true" tabIndex={-1} className="block overflow-hidden rounded-3xl">
        <img
          src={isDark ? wardNight : wardDay}
          alt=""
          width="1200"
          height="750"
          loading="lazy"
          className="h-auto w-full transition duration-500 hover:scale-[1.02] motion-reduce:transition-none"
        />
      </Link>
    </section>
  );
}

/** What a doctor sees, copied from the patient brief with a made-up patient. */
function SummaryExample() {
  return (
    <figure>
      <div className="shadow-device rounded-3xl border border-line bg-elevated p-6 text-[15px] leading-[1.55] sm:p-8">
        <p className="font-semibold text-ink">AI summary</p>
        <p className="text-[13.5px] text-ink-secondary">
          A draft for the doctor only. It can be wrong or miss something. Check it against the record.
        </p>
        <ul className="mt-4 flex list-disc flex-col gap-2 pl-5 text-ink">
          <li>30-year-old with sore throat and itchy skin for 3 days.</li>
          <li>The doctor’s diagnosis was allergic rash.</li>
          <li>Hemoglobin was marked Low at 10.8 g/dL.</li>
          <li>The CBC result is still UNREAD.</li>
        </ul>
        <div className="mt-5 text-warn">
          <p className="font-semibold">Not in this summary:</p>
          <ul className="mt-1 flex list-disc flex-col gap-1.5 pl-5">
            <li>A prescription was CANCELLED. Reason: Wrong strength</li>
            <li>Test ordered: Urine routine. Result OVERDUE.</li>
          </ul>
        </div>
      </div>
      <figcaption className="mt-4 text-[14.5px] text-ink-secondary">
        An example with a made-up patient. The doctor also sees what the AI left out.
      </figcaption>
    </figure>
  );
}

function Safety() {
  return (
    <section id="safety" className={`${SECTION} scroll-mt-[calc(var(--bar-h)+4rem)]`}>
      <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
        <div>
          <Heading>AI helps the doctor. The doctor decides.</Heading>
          <ul className="mt-9 flex flex-col gap-7">
            {SAFETY.map(([icon, title, text]) => (
              <li key={icon} className="flex gap-5">
                <ClinicIcon name={icon} className="h-11 w-11" />
                <div>
                  <h3 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">{title}</h3>
                  <p className="mt-1 text-[15.5px] leading-[1.6] text-ink-secondary">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <SummaryExample />
      </div>
    </section>
  );
}

export function LandingPage() {
  const navigate = useNavigate();
  const { session, signInDemo } = useAuth();
  const { doctors, failed, load } = useDoctors();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const openDemo = (role) => {
    signInDemo(role);
    navigate(homeFor(role));
  };
  const soon = doctors ? soonest(doctors) : [];

  return (
    <div className="landing-bg min-h-screen text-ink">
      <header
        className={`sticky top-(--bar-h) z-40 border-b transition-colors ${
          scrolled ? 'glass-bar border-line' : 'nav-top border-transparent'
        }`}
      >
        <div className={`${WRAP} flex h-16 items-center justify-between gap-4`}>
          <Link to="/" className="inline-flex items-center gap-2 font-semibold tracking-[-0.025em] text-ink">
            <BrandMark className="h-[22px] w-[22px]" />
            <span>MediFlow</span>
          </Link>
          <div className="hidden items-center gap-6 md:flex">
            <PublicLinks className="flex" />
            <a href="#safety" className="text-[13px] font-medium text-ink-secondary transition hover:text-ink">
              How the AI stays safe
            </a>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <RollButton
              as={Link}
              to={session ? homeFor(session.role) : '/auth'}
              className="inline-flex h-9 items-center rounded-full bg-action px-4 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
            >
              {session ? 'Dashboard' : 'Sign in'}
            </RollButton>
          </div>
        </div>
      </header>

      <main>
        <section className="hero-bg">
          <div
            className={`${WRAP} grid items-center gap-12 pb-20 pt-10 md:pt-16 lg:grid-cols-[1.08fr_0.92fr] lg:gap-16 lg:pb-32`}
          >
            <div className="flex flex-col items-start gap-6">
              <h1 className="text-balance font-serif text-[clamp(2.75rem,6vw,5.25rem)] font-normal leading-[1.03] tracking-[-0.03em] text-ink">
                See the right doctor, without the wait
              </h1>
              <p className="max-w-[500px] text-[clamp(1.05rem,1.4vw,1.2rem)] leading-[1.55] text-ink-secondary">
                Choose a department, see who is free and book your visit. Your medicines, tests and
                reminders stay in one place afterwards.
              </p>
              <div className="flex flex-wrap gap-3">
                <RollButton as={Link} to="/departments" className={MAIN}>
                  Book a doctor
                </RollButton>
                {session ? (
                  <RollButton as={Link} to={homeFor(session.role)} className={SECOND}>
                    Open your dashboard
                  </RollButton>
                ) : (
                  <RollButton type="button" onClick={() => openDemo('patient')} className={SECOND}>
                    Try the demo
                  </RollButton>
                )}
              </div>
            </div>
            <BookingCard doctors={doctors} failed={failed} onRetry={load} />
          </div>
        </section>

        <section className={SECTION}>
          <div className="mb-10 flex flex-wrap items-end justify-between gap-5">
            <Heading>Nine departments, one clinic</Heading>
            <p className="max-w-[300px] text-[16px] leading-[1.55] text-ink-secondary">
              Not sure where to go? Start with General medicine.
            </p>
          </div>
          <DepartmentCards />
        </section>

        {soon.length > 0 && <SoonDoctors doctors={soon} />}
        {/* The key loads the prices again when demo mode starts on this page. */}
        <Checkups key={session?.mode || 'visitor'} />
        <Wards />
        <Safety />

        {!session && (
          <section className="bg-active">
            <div className={`${WRAP} flex flex-col items-center gap-6 py-20 text-center`}>
              <Heading className="max-w-[760px]">Look around as a patient, a doctor or reception</Heading>
              <p className="max-w-[460px] text-balance text-[17px] leading-[1.55] text-ink-secondary">
                The demo needs no account, and all people in it are made up.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {DEMOS.map(([role, label]) => (
                  <RollButton
                    key={role}
                    type="button"
                    aria-label={`Open the demo as ${label}`}
                    onClick={() => openDemo(role)}
                    className={role === 'patient' ? MAIN : SECOND}
                  >
                    {label}
                  </RollButton>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-line py-8 text-[13.5px] text-ink-secondary">
        <div className={`${WRAP} flex flex-col gap-5`}>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <span className="inline-flex items-center gap-2 font-semibold text-ink">
              <BrandMark className="h-[18px] w-[18px]" />
              MediFlow
            </span>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-3">
              <Link to="/departments" className="hover:text-ink">Departments</Link>
              <Link to="/doctors" className="hover:text-ink">Doctors</Link>
              <Link to="/checkups" className="hover:text-ink">Health check-ups</Link>
              <Link to="/beds" className="hover:text-ink">Walk through the beds</Link>
              <Link to="/auth?role=patient" className="hover:text-ink">Patient sign in</Link>
              <Link to="/auth?role=clinician" className="hover:text-ink">Clinic staff sign in</Link>
            </nav>
          </div>
          <p>
            Test version with made-up data. Not a medical device: MediFlow does not diagnose or
            prescribe. In an emergency, call 112.
          </p>
        </div>
      </footer>
    </div>
  );
}
