import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { pickedTime } from '../lib/pickedTime.js';
import { BrandMark } from './BrandMark.jsx';
import { ClinicIcon } from './ClinicIcon.jsx';
import { RollButton } from './RollButton.jsx';
import { ThemeToggle } from './ThemeToggle.jsx';

const ACTION = 'cursor-pointer rounded-full bg-action font-semibold text-action-ink transition hover:bg-action-hover';

const FADE_MS = 220;

/**
 * The menu and the title around every page of a person who is signed in.
 * menu: [{ title, items: [{ key, label, icon, count, large }] }], where icon is a name in ClinicIcon.
 * action: the main button, { label, shortLabel, onClick }. A phone shows shortLabel at the top.
 * Without a label the button is only on a phone. Without an action there is no button. aside: what stands beside the title.
 */
export function PageShell({ menu, activeKey, onNav, action, title, aside, children }) {
  const { session, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const page = useRef(null);

  // The next page fades in instead of jumping.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    page.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' });
  }, [title]);

  const go = (run) => {
    setMenuOpen(false);
    run();
  };
  const handleSignOut = () => {
    pickedTime.clear();
    signOut();
    navigate('/');
  };

  return (
    <div className="page-bg grid min-h-[calc(100vh-var(--bar-h))] grid-cols-1 text-ink md:grid-cols-[268px_minmax(0,1fr)] print:block print:bg-white">
      {menuOpen && (
        <div onClick={() => setMenuOpen(false)} className="fixed inset-0 z-40 bg-black/35 md:hidden" />
      )}

      <aside
        className={`fixed left-0 top-(--bar-h) z-50 flex h-[calc(100dvh-var(--bar-h))] w-[268px] flex-col gap-4 border-r border-line bg-surface px-4 py-5 transition-[translate,visibility] md:sticky md:translate-x-0 print:hidden ${
          menuOpen ? 'translate-x-0 shadow-float' : '-translate-x-full max-md:invisible'
        }`}
      >
        <Link to="/" className="inline-flex items-center gap-2 self-start px-3 text-[17px] font-semibold tracking-[-0.025em]">
          <BrandMark className="h-5 w-5" />
          MediFlow
        </Link>
        {action?.label && (
          <RollButton type="button" onClick={() => go(action.onClick)} className={`h-11 shrink-0 px-4 text-[15px] ${ACTION}`}>
            {action.label}
          </RollButton>
        )}

        <nav aria-label="Your pages" className="-mx-1 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-1">
          {menu.map(({ title: group, items }) => (
            <div key={group || 'home'} role="group" aria-label={group}>
              {group && <div className="px-3 pb-1 text-[13px] text-ink-muted">{group}</div>}
              {items.map(({ key, label, icon, count, large }) => (
                <button
                  key={key}
                  type="button"
                  aria-current={key === activeKey ? 'page' : undefined}
                  onClick={() => go(() => onNav(key))}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left transition ${
                    large ? 'min-h-13.5 text-[16px]' : 'min-h-10.5 text-[15px]'
                  } ${
                    key === activeKey
                      ? 'bg-active font-semibold text-ink'
                      : `${large ? 'font-semibold text-ink' : 'font-medium text-ink-secondary'} hover:bg-hover hover:text-ink`
                  }`}
                >
                  <ClinicIcon name={icon} className="icon-small h-5.5 w-5.5" />
                  {label}
                  {count > 0 && (
                    <span className="ml-auto min-w-6 rounded-full bg-action px-1.5 py-0.5 text-center text-[12.5px] font-semibold tabular-nums text-action-ink">
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="px-3">
            <div className="truncate text-[14.5px] font-semibold">{session?.name || session?.username}</div>
            {session?.mode !== 'live' && (
              <div className="text-[13px] text-ink-muted">Demo mode, with made-up data</div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle className="flex-1" />
            <RollButton
              type="button"
              onClick={handleSignOut}
              className="inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-elevated text-[12px] font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </RollButton>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="glass-bar sticky top-(--bar-h) z-30 flex h-[60px] items-center justify-between gap-3 border-b border-line px-3 md:hidden print:hidden">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl hover:bg-hover"
          >
            <Menu className="h-5.5 w-5.5" />
          </button>
          <Link to="/" className="inline-flex items-center gap-2 font-semibold tracking-[-0.025em]">
            <BrandMark className="h-5 w-5" />
            MediFlow
          </Link>
          {action ? (
            <RollButton type="button" onClick={action.onClick} className={`h-10 px-4 text-[14px] ${ACTION}`}>
              {action.shortLabel}
            </RollButton>
          ) : (
            <span className="w-11" />
          )}
        </header>

        <main ref={page} className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-5 pb-14 pt-6 md:px-9 md:pt-9 print:max-w-none print:p-0">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-1 print:hidden">
            <h1 className="font-serif text-[clamp(34px,3.8vw,52px)] leading-[1.08] tracking-[-0.03em]">{title}</h1>
            {aside}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
