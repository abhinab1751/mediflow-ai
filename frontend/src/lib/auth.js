import { CONFIG, oidcEndpoint } from './config.js';

const SESSION_KEY = 'mediflow_session_v1';
// Sent when a live session can no longer be renewed, so the app returns to the sign-in page.
export const SESSION_EXPIRED_EVENT = 'mediflow:session-expired';

export function expireSession() {
  clearStoredSession();
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

// In localStorage, because the link in the email opens a second tab that finishes the sign-in.
const PKCE_KEY = 'mediflow_pkce_v1';

function parseJwt(token) {
  try {
    const part = token.split('.')[1];
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '='));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function roleFromClaims(claims) {
  const roles = (claims && claims.realm_access && claims.realm_access.roles) || [];
  // The highest role first, as in backend/app/services/accounts.py.
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('clinician')) return 'clinician';
  if (roles.includes('reception')) return 'reception';
  return 'patient';
}

const HOMES = {
  admin: '/admin',
  clinician: '/clinician',
  reception: '/reception',
  patient: '/patient',
};
export const ROLE_NAMES = {
  admin: 'an admin',
  clinician: 'a doctor',
  reception: 'reception staff',
  patient: 'a patient',
};
/** The page that a person sees after signing in. */
export const homeFor = (role) => HOMES[role] || HOMES.patient;

function base64Url(bytes) {
  let str = '';
  bytes.forEach((b) => {
    str += String.fromCharCode(b);
  });
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkce() {
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const verifier = base64Url(verifierBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    // Keep expired live session if a refreshToken exists so api.js can refresh it transparently.
    if (
      session.mode === 'live' &&
      !session.refreshToken &&
      session.expiresAt &&
      Date.now() > session.expiresAt
    ) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

let refreshInFlight = null;

export async function refreshSession() {
  const current = getStoredSession();
  if (!current || current.mode !== 'live' || !current.refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: CONFIG.keycloakClientId,
        refresh_token: current.refreshToken,
      });
      const res = await fetch(oidcEndpoint('token'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      if (!res.ok) {
        expireSession();
        return null;
      }
      const tokens = await res.json();
      const claims = parseJwt(tokens.access_token) || {};
      return saveSession({
        mode: 'live',
        token: tokens.access_token,
        refreshToken: tokens.refresh_token || current.refreshToken,
        expiresAt: Date.now() + (tokens.expires_in || 300) * 1000 - 15000,
        username: claims.preferred_username || claims.email || current.username,
        name: current.name || claims.name,
        role: roleFromClaims(claims),
      });
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export function saveSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
  return session;
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(PKCE_KEY);
  } catch {
    // ignore
  }
}

export function createDemoSession(role = 'patient', emailOrName = '') {
  const cleanName = emailOrName.split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '');
  return saveSession({
    mode: 'demo',
    token: null,
    username: cleanName || `${role}_demo`,
    role,
  });
}

export async function signInWithPassword(username, password) {
  const body = new URLSearchParams({
    grant_type: 'password',
    client_id: CONFIG.keycloakClientId,
    username: username.trim(),
    password,
    scope: 'openid profile email',
  });
  const res = await fetch(oidcEndpoint('token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    let msg = 'Invalid credentials.';
    try {
      const data = await res.json();
      msg = data.error_description || data.error || msg;
    } catch {
      // ignore
    }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const tokens = await res.json();
  const claims = parseJwt(tokens.access_token) || {};
  return saveSession({
    mode: 'live',
    token: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + (tokens.expires_in || 300) * 1000 - 5000,
    username: claims.preferred_username || claims.email || username.trim(),
    name: claims.name,
    role: roleFromClaims(claims),
  });
}

/** Ends the session at Keycloak too, so the next person on this computer must sign in. */
export function endKeycloakSession(session) {
  if (session?.mode !== 'live' || !session.refreshToken) return;
  fetch(oidcEndpoint('logout'), {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CONFIG.keycloakClientId,
      refresh_token: session.refreshToken,
    }),
  }).catch(() => {}); // offline: the session ends by itself after a while
}

const PAGES = { signin: 'auth', signup: 'registrations', forgot: 'forgot-credentials' };

/** Opens Keycloak's own page: signin, signup or forgot. It comes back here signed in. */
export async function openKeycloak(page, { google = false, email = '' } = {}) {
  // Fails here, with a clear message, instead of on an empty browser page.
  await fetch(`${CONFIG.keycloakUrl}/realms/${CONFIG.keycloakRealm}/.well-known/openid-configuration`);
  const { verifier, challenge } = await createPkce();
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const redirectUri = `${window.location.origin}/`;
  localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, redirectUri }));
  const params = new URLSearchParams({
    client_id: CONFIG.keycloakClientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: 'openid profile email',
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    prompt: 'login', // never continue as the last person who used this browser
    ...(google ? { kc_idp_hint: 'google' } : {}),
    ...(email ? { login_hint: email } : {}),
  });
  window.location.assign(`${oidcEndpoint(PAGES[page])}?${params.toString()}`);
}

let callbackInFlight = null;

// The sign-in code works only once, but React StrictMode runs effects twice in development.
// Both runs share one exchange so neither loses the result.
export function handleOidcCallbackIfPresent() {
  callbackInFlight ??= handleOidcCallback();
  return callbackInFlight;
}

async function handleOidcCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  if (!code && !(state && params.has('error'))) return null;

  const savedRaw = localStorage.getItem(PKCE_KEY);
  localStorage.removeItem(PKCE_KEY);
  if (!savedRaw || !code) {
    // Another tab has finished this sign-in, or it took too long.
    const session = getStoredSession();
    window.location.replace(session ? homeFor(session.role) : '/auth');
    return null;
  }
  const saved = JSON.parse(savedRaw);
  if (saved.state !== state) {
    throw new Error('Authentication state mismatch. Please try signing in again.');
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: CONFIG.keycloakClientId,
    code,
    redirect_uri: saved.redirectUri,
    code_verifier: saved.verifier,
  });
  const res = await fetch(oidcEndpoint('token'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  window.history.replaceState({}, '', `${window.location.pathname}`);
  if (!res.ok) throw new Error('Could not complete Keycloak sign-in.');
  const tokens = await res.json();
  const claims = parseJwt(tokens.access_token) || {};
  return saveSession({
    mode: 'live',
    token: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + (tokens.expires_in || 300) * 1000 - 5000,
    username: claims.preferred_username || claims.email || 'user',
    name: claims.name,
    role: roleFromClaims(claims),
  });
}
