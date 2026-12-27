import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  SESSION_EXPIRED_EVENT,
  clearStoredSession,
  createDemoSession,
  endKeycloakSession,
  getStoredSession,
  handleOidcCallbackIfPresent,
  saveSession,
  signInWithPassword,
} from '../lib/auth.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => getStoredSession());
  const [ready, setReady] = useState(false);
  const [justSignedInViaSSO, setJustSignedInViaSSO] = useState(false);

  useEffect(() => {
    let active = true;
    handleOidcCallbackIfPresent()
      .then((cbSession) => {
        if (active && cbSession) {
          setSession(cbSession);
          setJustSignedInViaSSO(true);
        }
      })
      .catch(() => {
        // ignore callback errors on initial boot
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => setSession(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const clearSSOFlag = () => setJustSignedInViaSSO(false);

  const signInDemo = (role, emailOrName) => {
    const next = createDemoSession(role, emailOrName);
    setSession(next);
    return next;
  };

  const signInLive = async (username, password) => {
    const next = await signInWithPassword(username, password);
    setSession(next);
    return next;
  };

  // The name from the person's profile replaces the one from the sign-up.
  const rename = useCallback((name) => {
    const current = getStoredSession(); // the newest one, because tokens are renewed in between
    if (name && current && current.name !== name) setSession(saveSession({ ...current, name }));
  }, []);

  const signOut = () => {
    endKeycloakSession(getStoredSession());
    clearStoredSession();
    setSession(null);
  };

  return (
    <AuthContext.Provider
      value={{ session, ready, justSignedInViaSSO, clearSSOFlag, signInDemo, signInLive, rename, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
