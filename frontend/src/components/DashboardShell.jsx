import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import { BrandMark } from './BrandMark.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { pickedTime } from '../lib/pickedTime.js';
import { initials } from '../lib/utils.js';
import { RollButton } from './RollButton.jsx';

export function DashboardShell({
  roleLabel,
  navItems,
  activeKey,
  onNav,
  title,
  topbarAction,
  hasProfile = true,
  children,
}) {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const live = session?.mode === 'live';

  const handleSignOut = () => {
    pickedTime.clear();
    signOut();
    navigate('/');
  };

  return (
    <div className="page-bg grid min-h-[calc(100vh-var(--bar-h))] grid-cols-1 text-ink md:grid-cols-[244px_1fr] print:block print:bg-white">
      {/* Mobile backdrop */}
      {menuOpen && (
        <div
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/35 md:hidden"
        />
      )}

      {/* Slim minimal sidebar */}
      <aside
        className={`print:hidden fixed left-0 top-(--bar-h) z-50 flex h-[calc(100dvh-var(--bar-h))] w-[244px] flex-col border-r border-line bg-surface px-3.5 py-4 transition-transform md:sticky md:translate-x-0 ${
          menuOpen ? 'translate-x-0 shadow-float' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-2 pb-5 pt-1">
          <Link to="/" className="inline-flex items-center gap-2 font-semibold tracking-[-0.025em] text-ink">
            <BrandMark className="h-5 w-5" />
            <span>MediFlow</span>
          </Link>
          <span className="rounded-full border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-muted">
            {roleLabel}
          </span>
        </div>

        <nav className="flex flex-1 flex-col gap-1" aria-label="Dashboard navigation">
          {navItems.map(({ key, label, icon: Icon, count }) => {
            const active = key === activeKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onNav(key);
                }}
                className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium transition ${
                  active
                    ? 'bg-subtle text-ink'
                    : 'text-ink-secondary hover:bg-hover hover:text-ink'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'opacity-100' : 'opacity-80'}`} />
                <span>{label}</span>
                {typeof count === 'number' && count > 0 && (
                  <span className="ml-auto rounded-full bg-active px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-2.5 border-t border-line pt-3.5">
          <button
            type="button"
            disabled={!hasProfile}
            onClick={() => {
              setMenuOpen(false);
              onNav('profile');
            }}
            aria-label={hasProfile ? 'Open your profile' : undefined}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition enabled:hover:bg-hover disabled:cursor-default"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-action text-[11.5px] font-semibold text-action-ink">
              {initials(session?.name || session?.username)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium text-ink">
                {session?.name || session?.username || 'user'}
              </div>
              <div className="text-[11.5px] capitalize text-ink-muted">
                {session?.role || roleLabel.toLowerCase()}
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            <ThemeToggle className="flex-1" />
            <RollButton
              type="button"
              onClick={handleSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line bg-elevated text-ink-secondary transition hover:border-line-strong hover:bg-hover hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" />
            </RollButton>
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-w-0 flex-col">
        <header className="print:hidden glass-bar sticky top-(--bar-h) z-30 flex h-[60px] items-center justify-between gap-4 border-b border-line px-5 md:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-secondary hover:bg-hover hover:text-ink md:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="truncate text-[15px] font-semibold tracking-[-0.02em] text-ink">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              title={live ? 'Connected to the clinic server' : 'Using made-up data saved in this browser'}
              className="hidden h-7 items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 text-[11.5px] font-medium text-ink-secondary sm:inline-flex"
            >
              <span className={`h-1.5 w-1.5 rounded-full ${live ? 'bg-success' : 'bg-warn'}`} />
              {live ? 'Online' : 'Demo mode'}
            </span>
            {topbarAction}
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-5 p-5 md:p-7 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
