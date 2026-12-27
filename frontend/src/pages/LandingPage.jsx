import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, FileText, HeartPulse, Shield, Stethoscope, User } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { HeroScene } from '../components/three/HeroScene.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { RollButton } from '../components/RollButton.jsx';

export function LandingPage() {
  const { isDark } = useTheme();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [email, setEmail] = useState('');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleStart = (e) => {
    e.preventDefault();
    const params = new URLSearchParams({ mode: 'signup' });
    if (email.trim()) params.set('email', email.trim());
    navigate(`/auth?${params.toString()}`);
  };

  const scrollTo = (id) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="landing-bg min-h-screen text-ink">
      {/* Minimal Sticky Nav */}
      <header
        className={`sticky top-0 z-40 h-16 border-b transition-colors ${
          scrolled ? 'glass-bar border-line' : 'nav-top border-transparent'
        }`}
      >
        <div className="mx-auto grid h-full max-w-[1120px] grid-cols-2 items-center gap-4 px-6 md:grid-cols-3">
          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary">
            <button
              type="button"
              onClick={() => scrollTo('overview')}
              className="cursor-pointer text-[13px] font-medium text-ink-secondary transition hover:text-ink"
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => scrollTo('workflow')}
              className="cursor-pointer text-[13px] font-medium text-ink-secondary transition hover:text-ink"
            >
              Workflow
            </button>
            <button
              type="button"
              onClick={() => scrollTo('portals')}
              className="cursor-pointer text-[13px] font-medium text-ink-secondary transition hover:text-ink"
            >
              Portals
            </button>
          </nav>

          <Link
            to="/"
            className="inline-flex items-center gap-2 font-semibold tracking-[-0.025em] text-ink md:justify-self-center"
          >
            <BrandMark className="h-[22px] w-[22px]" />
            <span>MediFlow</span>
          </Link>

          <div className="flex items-center justify-end gap-2">
            <ThemeToggle />
            {session ? (
              <RollButton
                as={Link}
                to={session.role === 'clinician' ? '/clinician' : '/patient'}
                className="inline-flex h-8 items-center rounded-full bg-action px-4 text-[12.5px] font-medium text-action-ink transition hover:bg-action-hover"
              >
                Dashboard
              </RollButton>
            ) : (
              <>
                <RollButton
                  as={Link}
                  to="/auth"
                  className="roll-plain hidden h-8 items-center rounded-full px-3 text-[13px] font-medium text-ink-secondary transition hover:bg-hover hover:text-ink sm:inline-flex"
                >
                  Sign in
                </RollButton>
                <RollButton
                  as={Link}
                  to="/auth?mode=signup"
                  className="inline-flex h-8 items-center rounded-full bg-action px-4 text-[12.5px] font-medium text-action-ink transition hover:bg-action-hover"
                >
                  Get started
                </RollButton>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Torch-inspired Hero with subtle interactive Three.js 3D lattice */}
        <section
          id="overview"
          className="hero-bg relative overflow-hidden border-b border-line px-6 pt-16 sm:pt-20"
        >
          <HeroScene isDark={isDark} />

          <div className="relative z-10 mx-auto flex max-w-[860px] flex-col items-center text-center">
            <h1 className="max-w-[680px] font-serif text-[clamp(2.75rem,6.2vw,4.75rem)] font-normal leading-[1.03] tracking-[-0.03em] text-ink">
              MediFlow is your
              <br />
              clinical memory
            </h1>

            <p className="mt-5 max-w-[490px] text-[15.5px] leading-[1.6] tracking-[-0.005em] text-ink-secondary">
              Structured patient intakes, evidence-grounded drafts, and human clinician review — all in one calm place.
            </p>

            {/* Pill email input + dark button (Torch reference) */}
            <form
              onSubmit={handleStart}
              className="mt-7 flex w-full max-w-[410px] items-center gap-2 rounded-full border border-line bg-elevated p-1.5 shadow-sm transition focus-within:border-line-strong"
            >
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter email"
                aria-label="Email address"
                className="h-9 min-w-0 flex-1 bg-transparent pl-4 pr-2 text-[13.5px] text-ink outline-none placeholder:text-ink-muted"
              />
              <RollButton
                type="submit"
                className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-action px-5 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
              >
                Get started
              </RollButton>
            </form>

            {/* Minimal social-proof row */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-[12px] text-ink-muted">
              <div className="flex items-center -space-x-1.5" aria-hidden="true">
                {['PT', 'DR', 'RN'].map((lbl) => (
                  <span
                    key={lbl}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-canvas bg-active text-[9.5px] font-semibold tracking-tight text-ink"
                  >
                    {lbl}
                  </span>
                ))}
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-canvas bg-action text-[11px] font-semibold text-action-ink">
                  +
                </span>
              </div>
              <span>A doctor checks every AI summary · Test version</span>
            </div>

            {/* Centerpiece Mobile Frame + Floating Pills & Clinical Icons */}
            <div className="relative mt-14 flex h-[406px] w-full max-w-[820px] items-end justify-center px-4">
              {/* Floating Icons */}
              <div className="animate-float shadow-float absolute left-24 top-10 hidden h-11 w-11 items-center justify-center rounded-2xl border border-line bg-elevated text-ink md:flex">
                <Stethoscope className="h-[18px] w-[18px]" />
              </div>
              <div className="animate-float-delayed shadow-float absolute bottom-24 left-20 hidden h-11 w-11 items-center justify-center rounded-2xl border border-line bg-elevated text-ink md:flex">
                <HeartPulse className="h-[18px] w-[18px]" />
              </div>
              <div className="animate-float-slow shadow-float absolute right-28 top-8 hidden h-11 w-11 items-center justify-center rounded-2xl border border-line bg-elevated text-ink md:flex">
                <Shield className="h-[18px] w-[18px]" />
              </div>
              <div className="animate-float shadow-float absolute right-32 top-48 hidden h-11 w-11 items-center justify-center rounded-2xl border border-line bg-elevated text-ink md:flex">
                <FileText className="h-[18px] w-[18px]" />
              </div>

              {/* Floating Chips */}
              <div className="animate-float-slow shadow-float absolute left-2 top-36 z-20 hidden rounded-full border border-line bg-elevated px-3.5 py-2 text-[12px] font-medium text-ink-secondary md:block">
                How long have symptoms lasted?
              </div>
              <div className="animate-float-delayed shadow-float absolute right-0 top-28 z-20 hidden rounded-full border border-line bg-elevated px-3.5 py-2 text-[12px] font-medium text-ink-secondary md:block">
                Any warning signs?
              </div>
              <div className="animate-float shadow-float absolute bottom-20 right-6 z-20 hidden rounded-full border border-line bg-elevated px-3.5 py-2 text-[12px] font-medium text-ink-secondary md:block">
                Draft ready for review
              </div>

              {/* Clean Phone Mockup */}
              <div className="shadow-device relative z-10 h-[392px] w-[304px] overflow-hidden rounded-t-[38px] border border-b-0 border-line bg-elevated p-3 pb-0">
                <div className="flex h-full flex-col rounded-t-[28px] border border-b-0 border-line-subtle bg-surface px-4 pb-5 pt-3.5 text-left">
                  <div className="mb-3 flex items-center justify-between text-[10.5px] font-semibold text-ink">
                    <span>9:41</span>
                    <div className="h-[18px] w-[66px] rounded-full bg-ink" aria-hidden="true" />
                    <span>100%</span>
                  </div>

                  <div className="mb-3.5 flex items-center justify-between border-b border-line-subtle pb-2.5">
                    <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                      Intake summary
                    </span>
                    <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-success-line bg-success-soft px-2 text-[10px] font-medium text-success">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      Clear
                    </span>
                  </div>

                  <div className="max-w-[88%] self-end rounded-2xl rounded-br-sm border border-line bg-subtle px-3 py-2 text-[11px] leading-[1.42] text-ink">
                    Mild sore throat and tired feeling for 4 days.
                  </div>

                  <p className="mt-3 text-[11.2px] leading-[1.48] text-ink-secondary">
                    Based on your intake,{' '}
                    <strong className="font-semibold text-ink">no configured warning signs</strong>{' '}
                    were detected. Your draft is ready for a clinician to review.
                  </p>

                  <div className="mt-3 rounded-xl border border-line bg-canvas p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-medium text-ink-muted">
                          Symptom duration
                        </div>
                        <div className="mt-0.5 text-[19px] font-semibold tracking-[-0.03em] text-ink tabular-nums">
                          4 days
                        </div>
                      </div>
                      <span className="text-[10px] text-ink-muted">Safety check passed</span>
                    </div>

                    <div className="mt-2.5 grid grid-cols-24 gap-[2px]">
                      {Array.from({ length: 24 }).map((_, i) => (
                        <span
                          key={i}
                          className={`block h-2.5 rounded-[2px] ${
                            i >= 4 && i <= 14
                              ? 'bg-success'
                              : i > 14 && i <= 17
                                ? 'bg-warn'
                                : 'bg-line'
                          }`}
                        />
                      ))}
                    </div>

                    <div className="mt-1.5 flex justify-between text-[9px] text-ink-muted">
                      <span>Mild / recent</span>
                      <span>Review window</span>
                    </div>
                  </div>

                  <div className="mt-auto flex items-center justify-between rounded-full border border-line bg-subtle px-3 py-2 text-[10.5px] text-ink-muted">
                    <span>Search approved guides…</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Step Workflow */}
        <section id="workflow" className="mx-auto max-w-[1120px] px-6 py-20">
          <div className="mb-11 max-w-[540px]">
            <div className="mb-2.5 text-[12px] font-medium text-ink-muted">Workflow</div>
            <h2 className="font-serif text-[clamp(1.95rem,3.3vw,2.6rem)] font-normal leading-[1.1] tracking-[-0.025em] text-ink">
              Calm structure from intake to review
            </h2>
            <p className="mt-3 text-[14.5px] leading-[1.6] text-ink-secondary">
              Every form is checked for urgent warning signs before the AI prepares a summary for a doctor.
            </p>
          </div>

          <div className="grid grid-cols-1 overflow-hidden rounded-2xl border border-line bg-elevated md:grid-cols-3">
            {[
              {
                num: '01',
                title: 'Structured intake',
                desc: 'Patients share age, duration, main concern, and warning signs — never names, phone numbers, or addresses.',
              },
              {
                num: '02',
                title: 'Safety check & draft',
                desc: 'Red-flag rules run immediately. Non-urgent intakes generate a provenance-tagged draft grounded in approved sources.',
              },
              {
                num: '03',
                title: 'Clinician decision',
                desc: 'A clinician inspects patient input, supporting passages, and the AI draft — then approves, edits, or rejects it.',
              },
            ].map((step, idx) => (
              <article
                key={step.num}
                className={`flex flex-col gap-3 p-7 ${
                  idx < 2 ? 'border-b border-line md:border-b-0 md:border-r' : ''
                }`}
              >
                <span className="text-[12px] font-medium tabular-nums text-ink-muted">
                  {step.num}
                </span>
                <h3 className="text-[17px] font-medium tracking-[-0.02em] text-ink">
                  {step.title}
                </h3>
                <p className="text-[13.5px] leading-[1.6] text-ink-secondary">{step.desc}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Two Portals */}
        <section id="portals" className="mx-auto max-w-[1120px] border-t border-line px-6 py-20">
          <div className="mb-11 max-w-[540px]">
            <div className="mb-2.5 text-[12px] font-medium text-ink-muted">Two portals</div>
            <h2 className="font-serif text-[clamp(1.95rem,3.3vw,2.6rem)] font-normal leading-[1.1] tracking-[-0.025em] text-ink">
              Built for patients and clinicians
            </h2>
            <p className="mt-3 text-[14.5px] leading-[1.6] text-ink-secondary">
              One simple page for patients to say what is wrong, and one for the clinic to run its day.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {[
              {
                to: '/auth?role=patient',
                icon: User,
                title: 'Patient portal',
                desc: 'Submit structured intakes, follow review status, manage consent, and search approved health guides.',
                points: [
                  'Instant check for urgent warning signs',
                  'Clear workflow status tracking',
                  'Grant or withdraw consent anytime',
                ],
                cta: 'Open patient sign in',
              },
              {
                to: '/auth?role=clinician',
                icon: Stethoscope,
                title: 'Clinician dashboard',
                desc: 'Work through the review queue with full patient context, source passages, and auditable draft decisions.',
                points: [
                  'Source-linked AI draft summaries',
                  'Edit before approving or reject with reason',
                  'Complete per-draft review history',
                ],
                cta: 'Open clinician sign in',
              },
            ].map(({ to, icon: Icon, title, desc, points, cta }) => (
              <Link
                key={title}
                to={to}
                className="group flex flex-col justify-between gap-7 rounded-2xl border border-line bg-elevated p-8 transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-sm"
              >
                <div>
                  <div className="mb-5 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-canvas text-ink">
                    <Icon className="h-[18px] w-[18px]" />
                  </div>
                  <h3 className="text-[20px] font-medium tracking-[-0.025em] text-ink">{title}</h3>
                  <p className="mt-2 text-[13.5px] leading-[1.6] text-ink-secondary">{desc}</p>
                  <ul className="mt-5 flex flex-col gap-2">
                    {points.map((pt) => (
                      <li
                        key={pt}
                        className="flex items-center gap-2.5 text-[13px] text-ink-secondary"
                      >
                        <Check className="h-3.5 w-3.5 shrink-0 text-ink" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <RollButton as="span" className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-[12.5px] font-medium text-ink">
                  {cta}
                  <ArrowRight className="h-3.5 w-3.5" />
                </RollButton>
              </Link>
            ))}
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-between gap-5 rounded-2xl border border-line bg-subtle px-8 py-7">
            <div>
              <h3 className="text-[16px] font-medium tracking-[-0.02em] text-ink">
                Not a medical device. Test version: made-up data only.
              </h3>
              <p className="mt-1 text-[13.5px] text-ink-secondary">
                MediFlow does not diagnose or prescribe. If you feel very unwell or have an emergency, call 112 immediately.
              </p>
            </div>
            <RollButton
              as={Link}
              to="/auth?mode=signup"
              className="inline-flex h-10 items-center rounded-full bg-action px-5 text-[13px] font-medium text-action-ink transition hover:bg-action-hover"
            >
              Continue to MediFlow
            </RollButton>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-6 py-7">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 text-[12.5px] text-ink-muted">
          <div className="inline-flex items-center gap-2 font-semibold text-ink">
            <BrandMark className="h-[18px] w-[18px]" />
            <span>MediFlow</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => scrollTo('overview')} className="cursor-pointer hover:text-ink">
              Overview
            </button>
            <button type="button" onClick={() => scrollTo('workflow')} className="cursor-pointer hover:text-ink">
              Workflow
            </button>
            <Link to="/auth?role=patient" className="hover:text-ink">
              Patient
            </Link>
            <Link to="/auth?role=clinician" className="hover:text-ink">
              Clinician
            </Link>
          </div>
          <span>Test version</span>
        </div>
      </footer>
    </div>
  );
}
