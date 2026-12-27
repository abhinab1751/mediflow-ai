import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';
import { RollButton } from './RollButton.jsx';

export function ThemeToggle({ className = '', compact = false }) {
  const { isDark, toggleTheme } = useTheme();
  return (
    <RollButton
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-line bg-elevated px-3 text-[12px] font-medium text-ink-secondary transition hover:border-line-strong hover:bg-hover hover:text-ink ${className}`}
    >
      {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      {!compact && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </RollButton>
  );
}
