import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Mail, Sparkles } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.jsx';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { BrandOrbScene } from '../components/three/BrandOrbScene.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { homeFor, openKeycloak } from '../lib/auth.js';
import { RollButton } from '../components/RollButton.jsx';

const ROLES = ['patient', 'clinician', 'reception', 'admin'];
const STAFF_HINTS = { reception: 'Your reception email', admin: 'Your admin email' }; // no demo account
const LOCAL = import.meta.env.DEV; // npm run dev. The website that is online shows no demo passwords or commands.
const NO_KEYCLOAK = LOCAL
  ? 'Could not reach the login service. Start it with: docker compose up -d. You can still use Demo mode.'
  : 'Could not reach the login service. Please try again in a minute.';
const BUTTON =
  'inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-line bg-elevated text-[13px] font-medium text-ink shadow-xs transition hover:border-line-strong hover:bg-hover disabled:opacity-50';

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function ErrorBox({ text }) {
  return (
    <div
      role="alert"
      className="rounded-md border border-danger-line bg-danger-soft px-3 py-2.5 text-[12.5px] leading-snug text-danger"
    >
      {text}
    </div>
  );
}

export function AuthPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const { signInDemo, signInLive } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [role, setRole] = useState(ROLES.includes(params.get('role')) ? params.get('role') : 'patient');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [google, setGoogle] = useState(false);

  const isSignup = mode === 'signup';

  useEffect(() => {
    api.loginOptions().then((options) => setGoogle(options.google)).catch(() => {});
    const onReturn = () => setLoading(false); // the browser's Back button
    window.addEventListener('pageshow', onReturn);
    return () => window.removeEventListener('pageshow', onReturn);
  }, []);

  const open = async (page, options) => {
    setLoading(true);
    setError('');
    try {
      await openKeycloak(page, options);
    } catch {
      setError(NO_KEYCLOAK);
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email or username.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const session = await signInLive(cleanEmail, password);
      showToast(`Signed in as ${session.name || session.username}`);
      navigate(homeFor(session.role));
    } catch (err) {
      setLoading(false);
      if (err instanceof TypeError) {
        setError(NO_KEYCLOAK);
      } else if (/not fully set up/i.test(err.message)) {
        open('signin', { email: cleanEmail }); // the email is not confirmed yet
      } else {
        setError(err.message || 'Sign-in failed.');
      }
    }
  };

  const handleDemo = () => {
    signInDemo(role, email.trim());
    showToast(`Signed in as demo ${role}`);
    navigate(homeFor(role));
  };

  return (
    <div className="grid min-h-[calc(100vh-var(--bar-h))] grid-cols-1 bg-surface text-ink md:grid-cols-[1.08fr_0.92fr]">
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
          <h1 className="font-serif text-[30px] font-normal leading-tight tracking-[-0.02em] text-ink">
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

          {isSignup ? (
            <div className="mt-6 flex flex-col gap-4">
              {error && <ErrorBox text={error} />}
              <RollButton
                type="button"
                disabled={loading}
                onClick={() => open('signup', { email: email.trim() })}
                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-action text-[13.5px] font-medium text-action-ink transition hover:bg-action-hover disabled:opacity-50"
              >
                <Mail className="h-3.5 w-3.5" />
                Sign up with email
              </RollButton>
              {google && (
                <RollButton type="button" disabled={loading} className={BUTTON} onClick={() => open('signin', { google: true })}>
                  <GoogleLogo />
                  Continue with Google
                </RollButton>
              )}
              <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                You get a patient account. Do you work at the clinic? Sign up here too, then ask the
                clinic's admin to open your pages.
              </p>
            </div>
          ) : (
            <>
              {/* Compact role switcher */}
              <div
                role="tablist"
                aria-label="Account role"
                className="mt-5 grid grid-cols-4 gap-0.5 rounded-md border border-line bg-subtle p-0.5"
              >
                {ROLES.map((r) => (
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
                {error && <ErrorBox text={error} />}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="auth-email" className="text-[12.5px] font-medium text-ink">
                    Email or username
                  </label>
                  <input
                    id="auth-email"
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={STAFF_HINTS[role] || (LOCAL ? `${role}_demo` : 'Your email')}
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
                      placeholder="Enter password"
                      autoComplete="current-password"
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

                <div className="-mt-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => open('forgot', { email: email.trim() })}
                    className="cursor-pointer text-[12.5px] text-ink-secondary transition hover:text-ink"
                  >
                    Forgot password?
                  </button>
                </div>

                <RollButton
                  type="submit"
                  disabled={loading}
                  className="mt-1 inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-md bg-action text-[13.5px] font-medium text-action-ink transition hover:bg-action-hover disabled:opacity-50"
                >
                  {loading ? 'Signing in…' : 'Sign in'}
                </RollButton>
              </form>

              <div className="my-5 flex items-center gap-3 text-[12px] text-ink-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">
                Or with
              </div>

              <div className={`grid gap-2.5 ${google ? 'grid-cols-2' : ''}`}>
                {google && (
                  <RollButton type="button" disabled={loading} className={BUTTON} onClick={() => open('signin', { google: true })}>
                    <GoogleLogo />
                    <span>Google</span>
                  </RollButton>
                )}
                <RollButton type="button" className={BUTTON} onClick={handleDemo}>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Demo {role}</span>
                </RollButton>
              </div>

              <div className="mt-5 rounded-md border border-line bg-subtle px-3 py-2.5 text-[12px] leading-relaxed text-ink-secondary">
                {!LOCAL ? (
                  'Only looking around? Then'
                ) : STAFF_HINTS[role] ? (
                  `${role === 'admin' ? 'Admins' : 'Reception staff'} sign in with their own account, or`
                ) : (
                  <>
                    Demo account:{' '}
                    <code className="rounded border border-line bg-elevated px-1 py-0.5 text-[11px] text-ink">
                      {role}_demo
                    </code>{' '}
                    or
                  </>
                )}{' '}
                click <strong className="font-semibold text-ink">Demo {role}</strong> to explore immediately{LOCAL ? '' : ' with made-up data'}.
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between text-[12px] text-ink-muted">
          <span>Test version · made-up data only</span>
          <span>Not a medical device</span>
        </div>
      </section>

      {/* Right panel — Pure minimal centered brand wordmark + subtle Three.js orb */}
      <aside
        aria-hidden="true"
        className="relative hidden flex-col items-center justify-center panel-bg overflow-hidden border-l border-line p-12 md:flex"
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
