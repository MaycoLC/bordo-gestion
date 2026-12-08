import { useState } from 'react';
import { Navigate, Outlet, useMatches } from 'react-router';
import { Lock } from 'lucide-react';
import { visibleNavigation } from '@/app/navigation';
import { isRouteDenied } from '@/app/route-handle';
import { useOrg } from '@/features/org/OrgProvider';
import { useNotificationsRealtime } from '@/features/notifications/api';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/feedback';
import { ButtonLink } from '@/components/ui/Button';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav } from './MobileNav';
import { Breadcrumbs } from './Breadcrumbs';
import { DemoBanner } from './DemoBanner';
import { IdleTimeout } from './IdleTimeout';

const SIDEBAR_KEY = 'bordo.sidebar.collapsed';

export function FullScreenStatus({ label }: { label: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-mist" aria-busy="true">
      <Spinner label={label} />
    </div>
  );
}

export function AppShell() {
  const { org, loading, error, can, moduleEnabled, refresh } = useOrg();
  const matches = useMatches();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1');
  useNotificationsRealtime();

  if (loading) return <FullScreenStatus label="Cargando tu organización…" />;
  if (error && !org) {
    return (
      <div className="grid min-h-dvh place-items-center bg-mist p-6">
        <ErrorState message={errorMessage(error)} onRetry={() => void refresh()} className="w-full max-w-md" />
      </div>
    );
  }
  if (!org) return <Navigate to="/bienvenida" replace />;

  const denied = isRouteDenied(matches, can, moduleEnabled);
  const toggle = () => {
    setCollapsed((v) => {
      localStorage.setItem(SIDEBAR_KEY, v ? '0' : '1');
      return !v;
    });
  };

  return (
    <div className="min-h-dvh bg-mist">
      <a
        href="#contenido"
        className="sr-only z-[80] rounded-[var(--radius-control)] bg-ink px-4 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Saltar al contenido
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggle} />
      <div className={cn('flex min-h-dvh flex-col transition-[padding] duration-200', collapsed ? 'lg:pl-[72px]' : 'lg:pl-64')}>
        <Topbar />
        <DemoBanner />
        <main id="contenido" tabIndex={-1} className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-4 pb-28 outline-none md:px-6 lg:px-8 lg:pb-10">
          <Breadcrumbs />
          {denied ? <Forbidden /> : <Outlet />}
        </main>
      </div>
      <MobileNav />
      <IdleTimeout />
    </div>
  );
}

function Forbidden() {
  return (
    <EmptyState
      className="mt-8"
      icon={<Lock className="size-6" aria-hidden />}
      title="No tenés acceso a esta sección"
      description="Tu rol no incluye este permiso o el módulo está desactivado en la organización. Si lo necesitás, pedíselo a un administrador."
      action={<ButtonLink to="/">Volver al inicio</ButtonLink>}
    />
  );
}

/** "/" lleva a la primera sección que el rol puede ver. */
export function HomeRedirect() {
  const { can, moduleEnabled } = useOrg();
  const first = visibleNavigation(can, moduleEnabled)[0];
  return <Navigate to={first?.to ?? '/mi-cuenta'} replace />;
}
