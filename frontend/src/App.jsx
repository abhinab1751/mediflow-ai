import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { homeFor } from './lib/auth.js';
import { EmergencyBar } from './components/EmergencyBar.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { BedsPage } from './pages/BedsPage.jsx';
import { CheckupPage } from './pages/CheckupPage.jsx';
import { CheckupsPage } from './pages/CheckupsPage.jsx';
import { DepartmentsPage } from './pages/DepartmentsPage.jsx';
import { DoctorPage } from './pages/DoctorPage.jsx';
import { DoctorsPage } from './pages/DoctorsPage.jsx';
import { PatientDashboard } from './pages/PatientDashboard.jsx';
import { AdminDashboard } from './pages/AdminDashboard.jsx';
import { ClinicianDashboard } from './pages/ClinicianDashboard.jsx';
import { ReceptionDashboard } from './pages/ReceptionDashboard.jsx';

/** Each role has its own pages. Someone with another role goes to theirs. */
function RequireAuth({ children, role }) {
  const { session, ready } = useAuth();
  if (!ready) return null;
  if (!session) return <Navigate to={`/auth?role=${role}`} replace />;
  if (session.role !== role) return <Navigate to={homeFor(session.role)} replace />;
  return children;
}

function CallbackRedirect() {
  const { session, justSignedInViaSSO, clearSSOFlag } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (justSignedInViaSSO && session) {
      clearSSOFlag();
      navigate(homeFor(session.role), { replace: true });
    }
  }, [justSignedInViaSSO, session, clearSSOFlag, navigate]);
  return null;
}

/** Patients and visitors always see the emergency bar. The clinic's own staff do not need it. */
function PageFrame({ children }) {
  const shown = !/^\/(clinician|reception|admin)/.test(useLocation().pathname);
  return (
    <div style={{ '--bar-h': shown ? '44px' : '0px' }}>
      {shown && <EmergencyBar />}
      {children}
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <CallbackRedirect />
            <PageFrame>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/departments" element={<DepartmentsPage />} />
                <Route path="/departments/:department" element={<DoctorsPage />} />
                <Route path="/doctors" element={<DoctorsPage />} />
                <Route path="/doctors/:id" element={<DoctorPage />} />
                <Route path="/beds" element={<BedsPage />} />
                <Route path="/checkups" element={<CheckupsPage />} />
                <Route path="/checkups/:key" element={<CheckupPage />} />
                <Route
                  path="/patient/*"
                  element={
                    <RequireAuth role="patient">
                      <PatientDashboard />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/clinician/*"
                  element={
                    <RequireAuth role="clinician">
                      <ClinicianDashboard />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/reception/*"
                  element={
                    <RequireAuth role="reception">
                      <ReceptionDashboard />
                    </RequireAuth>
                  }
                />
                <Route
                  path="/admin/*"
                  element={
                    <RequireAuth role="admin">
                      <AdminDashboard />
                    </RequireAuth>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </PageFrame>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
