import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import './styles.css';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider, Loading } from './components/Feedback';
import { Layout } from './components/Layout';
import { SignIn, SignUp, VerifyMfa } from './pages/Auth';
import { Overview } from './pages/Overview';
import { AddDevice } from './pages/AddDevice';
import { DeviceDetail } from './pages/DeviceDetail';
import { Alerts } from './pages/Alerts';
import { Accounts } from './pages/Accounts';
import { Privacy } from './pages/Privacy';
import { Settings } from './pages/Settings';
import { NotFound, PrivacyNotice } from './pages/Static';

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, mfaPending, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <main className="auth-wrap"><Loading /></main>;
  if (!user) return <Navigate to="/signin" replace state={{ from: loc.pathname + loc.search }} />;
  if (mfaPending) return <Navigate to="/verify" replace state={{ from: loc.pathname + loc.search }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, mfaPending, loading } = useAuth();
  if (loading) return <main className="auth-wrap"><Loading /></main>;
  if (user && !mfaPending) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function RequirePendingMfa({ children }: { children: ReactNode }) {
  const { user, mfaPending, loading } = useAuth();
  if (loading) return <main className="auth-wrap"><Loading /></main>;
  if (!user) return <Navigate to="/signin" replace />;
  if (!mfaPending) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/signin" element={<PublicOnly><SignIn /></PublicOnly>} />
      <Route path="/signup" element={<PublicOnly><SignUp /></PublicOnly>} />
      <Route path="/verify" element={<RequirePendingMfa><VerifyMfa /></RequirePendingMfa>} />
      <Route path="/privacy-notice" element={<PrivacyNotice />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route path="/" element={<Overview />} />
        <Route path="/devices/add" element={<AddDevice />} />
        <Route path="/devices/:id" element={<DeviceDetail />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/accounts" element={<Accounts />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  );
}
