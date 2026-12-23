import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { PatientDashboard } from './pages/PatientDashboard.jsx';
import { ClinicianDashboard } from './pages/ClinicianDashboard.jsx';

function RequireAuth({ children, fallbackRole }) {
  const { session, ready } = useAuth();
  if (!ready) return null;
  if (!session) return <Navigate to={`/auth?role=${fallbackRole}`} replace />;
  return children;
}

function CallbackRedirect() {
  const { session, justSignedInViaSSO, clearSSOFlag } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (justSignedInViaSSO && session) {
      clearSSOFlag();
      navigate(session.role === 'clinician' ? '/clinician' : '/patient', { replace: true });
    }
  }, [justSignedInViaSSO, session, clearSSOFlag, navigate]);
  return null;
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <CallbackRedirect />
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route
                path="/patient/*"
                element={
                  <RequireAuth fallbackRole="patient">
                    <PatientDashboard />
                  </RequireAuth>
                }
              />
              <Route
                path="/clinician/*"
                element={
                  <RequireAuth fallbackRole="clinician">
                    <ClinicianDashboard />
                  </RequireAuth>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
