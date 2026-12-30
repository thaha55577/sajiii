import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { api } from './services/api';
import type { AppStatus, PortalRole } from './types/artwork';
import { AsciiLoadingScreen } from './components/AsciiLoadingScreen';
import { PortalLogin } from './pages/PortalLogin';
import { UserPortal } from './pages/UserPortal';
import { AdminDashboard } from './pages/AdminDashboard';

function AppShell() {
  const navigate = useNavigate();
  const [introDone, setIntroDone] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [role, setRole] = useState<PortalRole | null>(null);
  const [status, setStatus] = useState<AppStatus>({
    appName: 'SAJIIII',
    tagline: 'FOR YOU SAJII',
    galleryHeading: 'A World Beyond Ordinary Images',
    gallerySubtitle: 'Every image holds a story. Every eye holds a thousand emotions.',
    aiAnimationConfigured: false,
    storageMode: 'local-secure-api',
  });

  useEffect(() => {
    Promise.all([
      api.getSession().catch(() => ({ authenticated: false, role: null })),
      api.getStatus().catch(() => null),
    ]).then(([session, st]) => {
      setRole(session.authenticated ? session.role : null);
      if (st) setStatus(st);
      setAuthChecked(true);
    });
  }, []);

  const handleAuthenticated = useCallback(
    (nextRole: PortalRole) => {
      setRole(nextRole);
      navigate(nextRole === 'admin' ? '/admin' : '/gallery', { replace: true });
    },
    [navigate]
  );

  const handleLogout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setRole(null);
    navigate('/', { replace: true });
  }, [navigate]);

  return (
    <>
      <AnimatePresence>
        {!introDone && <AsciiLoadingScreen onComplete={() => setIntroDone(true)} />}
      </AnimatePresence>

      {authChecked && introDone && (
        <Routes>
          <Route
            path="/"
            element={
              role === 'admin' ? (
                <Navigate to="/admin" replace />
              ) : role === 'user' ? (
                <Navigate to="/gallery" replace />
              ) : (
                <PortalLogin
                  defaultPortal="user"
                  studioName={status.appName}
                  tagline={status.tagline}
                  onAuthenticated={handleAuthenticated}
                />
              )
            }
          />

          <Route
            path="/admin/login"
            element={
              role === 'admin' ? (
                <Navigate to="/admin" replace />
              ) : (
                <PortalLogin
                  defaultPortal="admin"
                  studioName={status.appName}
                  tagline={status.tagline}
                  onAuthenticated={handleAuthenticated}
                />
              )
            }
          />

          <Route
            path="/gallery"
            element={
              role ? (
                <UserPortal
                  role={role}
                  onSwitchToAdmin={role === 'admin' ? () => navigate('/admin') : undefined}
                  onLogout={handleLogout}
                />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />

          <Route
            path="/admin"
            element={
              role === 'admin' ? (
                <AdminDashboard
                  aiAnimationConfigured={status.aiAnimationConfigured}
                  onOpenUserPreview={() => navigate('/gallery')}
                  onLogout={handleLogout}
                />
              ) : (
                <Navigate to="/admin/login" replace />
              )
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
