import React, { useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { homeFor } from '../lib/auth.js';
import { BrandMark } from './BrandMark.jsx';
import { Loading } from './EmptyState.jsx';
import { RollButton } from './RollButton.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';

const LINKS = [
  ['/departments', 'Departments'],
  ['/doctors', 'Doctors'],
  ['/checkups', 'Health check-ups'],
  ['/beds', 'Beds'],
];

export function PublicLinks({ className = '' }) {
  return (
    <nav className={`items-center gap-4 whitespace-nowrap sm:gap-6 ${className}`} aria-label="Primary">
      {LINKS.map(([to, label]) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `text-[13px] font-medium transition hover:text-ink ${isActive ? 'text-ink' : 'text-ink-secondary'}`
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

/** The frame of the pages that everyone can open without signing in. */
export function PublicLayout({ title, children }) {
  const { session } = useAuth();
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    const before = document.title;
    document.title = `${title} | MediFlow`;
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <div className="landing-bg min-h-[calc(100vh-var(--bar-h))] text-ink">
      <div className="page-bg flex min-h-[calc(100vh-var(--bar-h))] flex-col">
        <header className="glass-bar sticky top-(--bar-h) z-40 border-b border-line">
          <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-4 px-6">
            <Link to="/" className="inline-flex items-center gap-2 font-semibold tracking-[-0.025em] text-ink">
              <BrandMark className="h-[22px] w-[22px]" />
              <span>MediFlow</span>
            </Link>
            <PublicLinks className="hidden sm:flex" />
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <RollButton
                as={Link}
                to={session ? homeFor(session.role) : '/auth'}
                className="inline-flex h-8 items-center rounded-full bg-action px-4 text-[12.5px] font-medium text-action-ink transition hover:bg-action-hover"
              >
                {session ? 'Dashboard' : 'Sign in'}
              </RollButton>
            </div>
          </div>
          <PublicLinks className="flex h-10 border-t border-line px-6 sm:hidden" />
        </header>
        <main className="mx-auto w-full max-w-[1120px] flex-1 px-6 pb-20 pt-10 sm:pt-14">
          {session && !api.isLive() && (
            <p className="mb-6 rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-[13px] text-warn">
              Demo mode. The doctors, free times and beds are made up.
            </p>
          )}
          {children}
        </main>
        <footer className="border-t border-line px-6 py-6 text-[12.5px] text-ink-muted">
          <div className="mx-auto flex max-w-[1120px] flex-wrap justify-between gap-3">
            <span>MediFlow does not diagnose or prescribe. In an emergency, call 112.</span>
            <span>Test version</span>
          </div>
        </footer>
      </div>
    </div>
  );
}

export function PageTitle({ children, about }) {
  return (
    <>
      <h1 className="font-serif text-[clamp(2.1rem,4.4vw,3rem)] font-normal leading-[1.08] tracking-[-0.025em] text-ink">
        {children}
      </h1>
      {about && <p className="mt-3 max-w-[600px] text-[15.5px] leading-[1.6] text-ink-secondary">{about}</p>}
    </>
  );
}

/** Shown while something loads, or when the server does not answer. what: "The doctors". */
export function ServerNotice({ failed, onRetry, what }) {
  const { session, signInDemo } = useAuth();
  if (!failed) return <Loading card className="mt-6" />;
  const button =
    'h-9 cursor-pointer rounded-lg border border-line bg-elevated px-3.5 text-[13px] font-medium text-ink transition hover:bg-hover';
  return (
    <div role="alert" className="mt-6 rounded-2xl border border-line bg-elevated p-6">
      <p className="text-[14px] text-ink">
        {what} could not be loaded, because the clinic&apos;s server did not answer.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <RollButton type="button" className={button} onClick={onRetry}>
          Try again
        </RollButton>
        {!session && (
          <RollButton
            type="button"
            className={button}
            onClick={() => {
              signInDemo('patient');
              onRetry();
            }}
          >
            Use demo mode with made-up data
          </RollButton>
        )}
      </div>
    </div>
  );
}
