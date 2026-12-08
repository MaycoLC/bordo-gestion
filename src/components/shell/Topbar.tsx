import { Link, useNavigate } from 'react-router';
import { Check, ChevronsUpDown, LogOut, Plus, Scale, Settings, UserRound } from 'lucide-react';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { useProfile } from '@/features/account/useProfile';
import { Menu } from '@/components/ui/layout';
import { cn, initials } from '@/lib/utils';
import { BrandMark } from './BrandMark';
import { GlobalSearch } from './GlobalSearch';
import { NotificationBell } from './NotificationBell';

export function Topbar() {
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-white/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-white/85 md:px-6 lg:px-8">
      <Link to="/" className="shrink-0 rounded-[var(--radius-control)] lg:hidden" aria-label="Ir al inicio">
        <BrandMark className="size-8" />
      </Link>
      <OrgSwitcher />
      <div className="ml-auto flex items-center gap-1 md:gap-2">
        <GlobalSearch />
        <NotificationBell />
        <UserMenu />
      </div>
    </header>
  );
}

function OrgSwitcher() {
  const { orgs, org, switchOrg } = useOrg();
  const navigate = useNavigate();
  if (!org) return null;

  return (
    <Menu
      label={`Organización activa: ${org.name}. Cambiar de organización`}
      align="left"
      className="min-w-0"
      trigger={
        <span className="flex min-w-0 items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left hover:bg-zinc-100">
          <span className="min-w-0">
            <span className="block max-w-[38vw] truncate text-sm font-semibold text-ink md:max-w-[280px]">{org.name}</span>
            <span className="hidden truncate text-xs text-zinc-500 sm:block">{org.role_name}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-zinc-400" aria-hidden />
        </span>
      }
    >
      {(close) => (
        <div>
          <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-zinc-500">Tus organizaciones</p>
          <ul>
            {orgs.map((o) => (
              <li key={o.organization_id}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    if (o.organization_id !== org.organization_id) {
                      switchOrg(o.organization_id);
                      navigate('/');
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-zinc-100"
                  aria-current={o.organization_id === org.organization_id ? 'true' : undefined}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-ink">{o.name}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      {o.role_name}
                      {o.is_demo ? ' · demostración' : ''}
                    </span>
                  </span>
                  {o.organization_id === org.organization_id && <Check className="size-4 text-wine" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-line pt-1">
            <Link
              to="/bienvenida"
              onClick={close}
              className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-graphite hover:bg-zinc-100"
            >
              <Plus className="size-4" aria-hidden />
              Crear otra organización
            </Link>
          </div>
        </div>
      )}
    </Menu>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const { canAny } = useOrg();
  const profile = useProfile();
  const navigate = useNavigate();
  const name = profile.data?.full_name || user?.email || '';

  const itemClass = 'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-graphite hover:bg-zinc-100';

  return (
    <Menu
      label="Menú de tu cuenta"
      trigger={
        <span
          className={cn(
            'grid size-9 place-items-center rounded-full bg-ink text-[13px] font-semibold text-white ring-offset-2 hover:ring-2 hover:ring-zinc-300',
          )}
          aria-hidden
        >
          {initials(name)}
        </span>
      }
    >
      {(close) => (
        <div>
          <div className="border-b border-line px-2.5 pt-1.5 pb-2.5">
            <p className="truncate text-sm font-semibold text-ink">{profile.data?.full_name || 'Sin nombre'}</p>
            <p className="truncate text-xs text-zinc-500">{user?.email}</p>
          </div>
          <div className="pt-1">
            <Link to="/mi-cuenta" onClick={close} className={itemClass}>
              <UserRound className="size-4" aria-hidden /> Mi cuenta
            </Link>
            {canAny('settings.manage', 'audit.read', 'privacy.manage') && (
              <Link to="/configuracion" onClick={close} className={itemClass}>
                <Settings className="size-4" aria-hidden /> Configuración
              </Link>
            )}
            <Link to="/legal/privacidad" onClick={close} className={itemClass}>
              <Scale className="size-4" aria-hidden /> Documentos legales
            </Link>
            <button
              type="button"
              className={itemClass}
              onClick={async () => {
                close();
                await signOut();
                navigate('/ingresar', { replace: true });
              }}
            >
              <LogOut className="size-4" aria-hidden /> Cerrar sesión
            </button>
          </div>
        </div>
      )}
    </Menu>
  );
}
