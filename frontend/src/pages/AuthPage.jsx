import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, Sparkles } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { BrandOrbScene } from '../components/three/BrandOrbScene.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { startKeycloakSSO } from '../lib/auth.js';

export function AuthPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const { signInDemo, signInLive } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [role, setRole] = useState(params.get('role') === 'clinician' ? 'clinician' : 'patient');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isSignup = mode === 'signup';

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email or username.');
      return;
    }
    if (isSignup && password.length < 12) {
      setError('Password must be at least 12 characters to match the MediFlow realm policy.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (isSignup) {
      signInDemo(role, cleanEmail);
      showToast(`Account ready in demo mode (${role})`);
      navigate(role === 'clinician' ? '/clinician' : '/patient');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const session = await signInLive(cleanEmail, password);
      showToast(`Signed in as ${session.username}`);
      navigate(session.role === 'clinician' ? '/clinician' : '/patient');
    } catch (err) {
      setLoading(false);
      if (err instanceof TypeError) {
        setError('Could not reach Keycloak (http://127.0.0.1:8080). Use Demo mode below to explore.');
      } else {
        setError(err.message || 'Sign-in failed.');
      }
    }
  };

  const handleDemo = () => {
    signInDemo(role, email.trim());
    showToast(`Signed in as demo ${role}`);
    navigate(role === 'clinician' ? '/clinician' : '/patient');
  };

  const handleSSO = async () => {
    try {
      await startKeycloakSSO();
    } catch {
      setError('Keycloak is not reachable at http://127.0.0.1:8080. Use Demo mode to preview.');
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-surface text-ink md:grid-cols-[1.08fr_0.92fr]">
      {/* Left panel — PlanetScale-inspired minimal split sign-in */}
      <section className="flex flex-col justify-between bg-surface px-6 pb-8 pt-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 -ml-2 text-[13px] font-medium text-ink-secondary transition hover:bg-hover hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </Link>
          <ThemeToggle />
        </div>

        <div className="mx-auto w-full max-w-[368px] py-8">
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.03em] text-ink">
            {isSignup ? 'Create an account' : 'Sign in'}
          </h1>
          <p className="mt-2 text-[13.5px] text-ink-secondary">
            {isSignup ? 'Already have an account? ' : 'New to MediFlow? '}
            <button
              type="button"
              onClick={() => {
                setMode(isSignup ? 'signin' : 'signup');
                setError('');
              }}
              className="cursor-pointer font-medium text-ink underline decoration-line-strong underline-offset-[3px] transition hover:decoration-ink"
            >
              {isSignup ? 'Sign in' : 'Sign up for an account'}
            </button>
            .
          </p>

          {/* Compact role switcher */}
          <div
            role="tablist"
            aria-label="Account role"
            className="mt-5 grid grid-cols-2 gap-0.5 rounded-md border border-line bg-subtle p-0.5"
          >
            {['patient', 'clinician'].map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={role === r}
                onClick={() => {
                  setRole(r);
                  setError('');
                }}
                className={`h-8 cursor-pointer rounded-[4px] text-[12.5px] font-medium capitalize transition ${
                  role === r
                    ? 'bg-elevated text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-4" noValidate>
            {error && (
              <div
                role="alert"
                className="rounded-md border border-danger-line bg-danger-soft px-3 py-2.5 text-[12.5px] leading-snug text-danger"
              >
                {error}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-email" className="text-[12.5px] font-medium text-ink">
                {isSignup ? 'Email' : 'Email or username'}
              </label>
              <input
                id="auth-email"
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={role === 'clinician' ? 'clinician_demo' : 'patient_demo'}
                autoComplete="username"
                className="h-10 w-full rounded-md border border-line bg-elevated px-3 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="auth-password" className="text-[12.5px] font-medium text-ink">
                Password
              </label>
              <div className="relative flex items-center">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSignup ? 'At least 12 characters' : 'Enter password'}
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  className="h-10 w-full rounded-md border border-line bg-elevated pl-3 pr-14 text-[13.5px] text-ink outline-none transition placeholder:text-ink-muted hover:border-line-strong focus:border-ink"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 cursor-pointer rounded px-1.5 py-1 text-[12px] font-medium text-ink-muted transition hover:text-ink"
                >
                  {showPassword ? 'hide' : 'show'}
                </button>
              </div>
            </div>

            {!isSignup && (
              <div className="-mt-1">
                <button
                  type="button"
                  onClick={() =>
                    showToast('Password resets are handled by Keycloak SSO in live mode.')
                  }
                  className="cursor-pointer text-[12.5px] text-ink-secondary transition hover:text-ink"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-md bg-action text-[13.5px] font-medium text-action-ink transition hover:bg-action-hover disabled:opacity-50"
            >
              {loading ? 'Signing in…' : isSignup ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-[12px] text-ink-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
            Or with
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleSSO}
              className="inline-flex h-9.5 cursor-pointer items-center justify-center gap-2 rounded-md border border-line bg-elevated text-[13px] font-medium text-ink shadow-xs transition hover:border-line-strong hover:bg-hover"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Keycloak SSO</span>
            </button>
            <button
              type="button"
              onClick={handleDemo}
              className="inline-flex h-9.5 cursor-pointer items-center justify-center gap-2 rounded-md border border-line bg-elevated text-[13px] font-medium text-ink shadow-xs transition hover:border-line-strong hover:bg-hover"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Demo {role}</span>
            </button>
          </div>

          <div className="mt-5 rounded-md border border-line bg-subtle px-3 py-2.5 text-[12px] leading-relaxed text-ink-secondary">
            Demo account:{' '}
            <code className="rounded border border-line bg-elevated px-1 py-0.5 text-[11px] text-ink">
              {role === 'clinician' ? 'clinician_demo' : 'patient_demo'}
            </code>{' '}
            or click <strong className="font-semibold text-ink">Demo {role}</strong> to explore immediately.
          </div>
        </div>

        <div className="flex items-center justify-between text-[12px] text-ink-muted">
          <span>Test version · made-up data only</span>
          <span>Not a medical device</span>
        </div>
      </section>

      {/* Right panel — Pure minimal centered brand wordmark + subtle Three.js orb */}
      <aside
        aria-hidden="true"
        className="relative hidden flex-col items-center justify-center overflow-hidden border-l border-line bg-canvas p-12 md:flex"
      >
        <BrandOrbScene isDark={isDark} />
        <div className="relative z-10 inline-flex items-center gap-3.5 text-ink">
          <BrandMark className="h-9 w-9" />
          <span className="text-[32px] font-semibold tracking-[-0.04em]">MediFlow</span>
        </div>
        <div className="absolute bottom-7 z-10 text-[12px] text-ink-muted">
          Human-supervised healthcare workflows
        </div>
      </aside>
    </div>
  );
}
