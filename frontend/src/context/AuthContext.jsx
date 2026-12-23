import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  clearStoredSession,
  createDemoSession,
  getStoredSession,
  handleOidcCallbackIfPresent,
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

  const signOut = () => {
    clearStoredSession();
    setSession(null);
  };

  return (
    <AuthContext.Provider
      value={{ session, ready, justSignedInViaSSO, clearSSOFlag, signInDemo, signInLive, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
