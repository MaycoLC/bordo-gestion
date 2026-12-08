import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { LogOut, Menu as MenuIcon, UserRound } from 'lucide-react';
import { MOBILE_PRIMARY, sectionOf, visibleNavigation } from '@/app/navigation';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { Dialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils';

/** Barra inferior en móvil: 4 accesos según el rol + "Más" con todo el menú. */
export function MobileNav() {
  const { can, moduleEnabled } = useOrg();
  const { signOut } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const items = visibleNavigation(can, moduleEnabled);
  const primary = MOBILE_PRIMARY.map((k) => items.find((i) => i.key === k))
    .filter((i): i is NonNullable<typeof i> => Boolean(i))
    .slice(0, 4);

  return (
    <>
      <nav
        aria-label="Navegación rápida"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {primary.map((item) => {
            const section = sectionOf(item);
            const active = pathname === section || pathname.startsWith(`${section}/`);
            const Icon = item.icon;
            return (
              <li key={item.key}>
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', active ? 'text-wine' : 'text-zinc-500')}
                >
                  <Icon className="size-5" aria-hidden />
                  <span className="max-w-full truncate px-1">{item.label}</span>
                </Link>
              </li>
            );
          })}
          <li className={cn(primary.length < 4 && `col-start-5`)}>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              className="flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-zinc-500"
            >
              <MenuIcon className="size-5" aria-hidden />
              Más
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={open} onClose={() => setOpen(false)} title="Menú" variant="sheet" size="sm">
        <nav aria-label="Menú completo">
          <ul className="space-y-1">
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.key}>
                  <Link
                    to={item.to}
                    onClick={() => setOpen(false)}
                    className="flex min-h-12 items-center gap-3 rounded-[var(--radius-control)] px-3 text-[15px] font-medium text-ink hover:bg-zinc-50"
                  >
                    <Icon className="size-5 text-zinc-500" aria-hidden />
                    {item.label}
                  </Link>
                  {(item.children?.length ?? 0) > 1 && (
                    <ul className="mb-1 ml-11 space-y-0.5">
                      {item.children?.map((c) => (
                        <li key={c.to}>
                          <NavLink
                            to={c.to}
                            end={c.end}
                            onClick={() => setOpen(false)}
                            className={({ isActive }) =>
                              cn('flex min-h-10 items-center rounded-md px-2 text-sm', isActive ? 'font-medium text-wine' : 'text-zinc-600')
                            }
                          >
                            {c.label}
                          </NavLink>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="mt-3 space-y-1 border-t border-line pt-3">
            <Link
              to="/mi-cuenta"
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center gap-3 rounded-[var(--radius-control)] px-3 text-[15px] text-ink hover:bg-zinc-50"
            >
              <UserRound className="size-5 text-zinc-500" aria-hidden /> Mi cuenta
            </Link>
            <button
              type="button"
              onClick={async () => {
                setOpen(false);
                await signOut();
                navigate('/ingresar', { replace: true });
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-[var(--radius-control)] px-3 text-[15px] text-ink hover:bg-zinc-50"
            >
              <LogOut className="size-5 text-zinc-500" aria-hidden /> Cerrar sesión
            </button>
          </div>
        </nav>
      </Dialog>
    </>
  );
}
