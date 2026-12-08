import { Link, useNavigate } from 'react-router';
import { AlertTriangle, Bell, Info, OctagonAlert } from 'lucide-react';
import { Menu } from '@/components/ui/layout';
import { Spinner } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/Toast';
import { useOrg } from '@/features/org/OrgProvider';
import { safeInternalLink, useMarkAllRead, useMarkRead, useNotifications, type NotificationRow } from '@/features/notifications/api';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

export function SeverityIcon({ severity, className }: { severity: NotificationRow['severity']; className?: string }) {
  if (severity === 'critical') return <OctagonAlert className={cn('size-4 text-danger', className)} aria-label="Crítica" />;
  if (severity === 'warning') return <AlertTriangle className={cn('size-4 text-warn', className)} aria-label="Advertencia" />;
  return <Info className={cn('size-4 text-zinc-500', className)} aria-label="Información" />;
}

export function NotificationBell() {
  const { fmt } = useOrg();
  const navigate = useNavigate();
  const toast = useToast();
  const list = useNotifications({ limit: 30 });
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const items = list.data ?? [];
  const unread = items.filter((n) => !n.read).length;

  return (
    <Menu
      label={unread > 0 ? `Notificaciones: ${unread} sin leer` : 'Notificaciones'}
      panelClassName="w-[22rem] max-sm:fixed max-sm:inset-x-3 max-sm:top-14 max-sm:w-auto max-sm:max-w-none"
      trigger={
        <span className="relative grid size-9 place-items-center rounded-[var(--radius-control)] text-graphite hover:bg-zinc-100">
          <Bell className="size-[18px]" aria-hidden />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-wine px-1 text-[10px] leading-none font-semibold text-white"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </span>
      }
    >
      {(close) => (
        <div>
          <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-2">
            <p className="text-sm font-semibold text-ink">Notificaciones</p>
            {unread > 0 && (
              <button
                type="button"
                disabled={markAll.isPending}
                onClick={() => markAll.mutate(undefined, { onError: (e) => toast.error(e) })}
                className="rounded px-1.5 py-0.5 text-xs font-medium text-wine hover:bg-wine-50 disabled:opacity-60"
              >
                Marcar todo como leído
              </button>
            )}
          </div>
          {list.isPending && (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          )}
          {list.isError && <p className="px-2.5 py-4 text-sm text-danger">No se pudieron cargar las notificaciones.</p>}
          {list.isSuccess && items.length === 0 && <p className="px-2.5 py-6 text-center text-sm text-zinc-500">No tenés notificaciones.</p>}
          {items.length > 0 && (
            <ul className="max-h-[60vh] overflow-y-auto">
              {items.slice(0, 8).map((n) => {
                const link = safeInternalLink(n.link);
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        if (!n.read) markRead.mutate([n.id]);
                        if (link) navigate(link);
                      }}
                      className={cn('flex w-full gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-zinc-50', !n.read && 'bg-wine-50/60')}
                    >
                      <SeverityIcon severity={n.severity} className="mt-0.5 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block text-sm text-ink', !n.read && 'font-semibold')}>{n.title}</span>
                        {n.body && <span className="line-clamp-2 block text-xs text-zinc-600">{n.body}</span>}
                        <span className="mt-0.5 block text-[11px] text-zinc-500">
                          {formatRelative(n.created_at, fmt)}
                          {n.resolved_at ? ' · resuelta' : ''}
                        </span>
                      </span>
                      {!n.read && <span className="sr-only">Sin leer</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-1 border-t border-line pt-1">
            <Link to="/notificaciones" onClick={close} className="block rounded-md px-2.5 py-2 text-center text-sm font-medium text-wine hover:bg-wine-50">
              Ver todas
            </Link>
          </div>
        </div>
      )}
    </Menu>
  );
}
