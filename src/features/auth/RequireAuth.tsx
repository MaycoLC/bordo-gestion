import { Navigate, Outlet, useLocation } from 'react-router';
import { OrgProvider } from '@/features/org/OrgProvider';
import { FullScreenStatus } from '@/components/shell/AppShell';
import { useAuth } from './AuthProvider';
import { PolicyGate } from './PolicyGate';

/** Rutas privadas: exige sesión, aceptación de políticas y carga la organización. */
export function RequireAuth() {
  const { user, loading, recovery } = useAuth();
  const location = useLocation();

  if (loading) return <FullScreenStatus label="Verificando tu sesión…" />;
  if (recovery) return <Navigate to="/restablecer" replace />;
  if (!user) {
    const next = location.pathname + location.search;
    return <Navigate to={next === '/' ? '/ingresar' : `/ingresar?next=${encodeURIComponent(next)}`} replace />;
  }

  return (
    <PolicyGate>
      <OrgProvider>
        <Outlet />
      </OrgProvider>
    </PolicyGate>
  );
}
