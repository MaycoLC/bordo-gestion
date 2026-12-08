import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Mail, MailOpen } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { pageRange, PAGE_SIZE, cn } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import { SeverityIcon } from '@/components/shell/NotificationBell';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, IconButton } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { Pagination } from '@/components/ui/DataTable';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';
import { NOTIFICATION_KIND_LABELS, safeInternalLink, useMarkAllRead, useMarkRead } from './api';

const FILTERS = ['estado', 'tipo', 'severidad'] as const;

export default function NotificationsPage() {
  const { orgId, fmt } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['notifications', orgId, 'page', f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      // "Sin leer" usa un join interno inverso: se piden las leídas por mí y se excluyen.
      let q = supabase
        .from('notifications')
        .select('id, kind, severity, title, body, link, created_at, resolved_at, notification_reads(read_at)', { count: 'exact' })
        .eq('organization_id', orgId);
      if (f.tipo) q = q.eq('kind', f.tipo);
      if (f.severidad) q = q.eq('severity', f.severidad as Enums<'notification_severity'>);
      if (f.estado === 'abiertas') q = q.is('resolved_at', null);
      if (f.estado === 'sin-leer') q = q.is('notification_reads', null);
      const { data, count, error } = await q.order('created_at', { ascending: false }).range(from, to);
      if (error) throw error;
      return { rows: data.map(({ notification_reads, ...n }) => ({ ...n, read: notification_reads.length > 0 })), count };
    },
  });

  const markUnread = useMutation({
    mutationFn: async (id: string) =>
      unwrap(await supabase.from('notification_reads').delete().eq('notification_id', id).eq('user_id', user?.id ?? '')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications', orgId] }),
    onError: (e) => toast.error(e),
  });

  const filtered = Object.values(f).some(Boolean);
  const unreadOnPage = (list.data?.rows ?? []).filter((n) => !n.read).length;

  return (
    <>
      <PageHeader
        title="Notificaciones"
        description="Alertas de stock, vencimientos, pedidos pendientes y cambios importantes. Cada persona ve las que corresponden a sus permisos."
        actions={
          <Button
            variant="secondary"
            icon={<CheckCheck className="size-4" aria-hidden />}
            loading={markAll.isPending}
            onClick={() =>
              markAll.mutate(undefined, {
                onSuccess: (n) => toast.success(n ? `${n} notificaciones marcadas como leídas.` : 'No había notificaciones sin leer.'),
                onError: (e) => toast.error(e),
              })
            }
          >
            Marcar todo como leído
          </Button>
        }
      />
      <Panel>
        <Toolbar>
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todas</option>
            <option value="sin-leer">Sin leer</option>
            <option value="abiertas">Sin resolver</option>
          </FilterSelect>
          <FilterSelect label="Tipo" value={f.tipo} onChange={(v) => set('tipo', v)}>
            <option value="">Todos los tipos</option>
            {Object.entries(NOTIFICATION_KIND_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Importancia" value={f.severidad} onChange={(v) => set('severidad', v)}>
            <option value="">Cualquier importancia</option>
            <option value="critical">Crítica</option>
            <option value="warning">Advertencia</option>
            <option value="info">Información</option>
          </FilterSelect>
        </Toolbar>
        {list.isPending ? (
          <LoadingBlock />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : list.data.rows.length === 0 ? (
          filtered ? (
            <EmptyState
              title="No hay notificaciones con esos filtros"
              action={
                <Button variant="secondary" size="sm" onClick={clear}>
                  Quitar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState icon={<Bell />} title="No tenés notificaciones" description="Acá vas a ver avisos de stock bajo, vencimientos y pedidos pendientes." />
          )
        ) : (
          <>
            <p className="sr-only" role="status">
              {unreadOnPage} sin leer en esta página.
            </p>
            <ul className="divide-y divide-line">
              {list.data.rows.map((n) => {
                const link = safeInternalLink(n.link);
                return (
                  <li key={n.id} className={cn('flex gap-3 px-4 py-3', !n.read && 'bg-wine-50/50')}>
                    <SeverityIcon severity={n.severity} className="mt-1 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {link ? (
                          <Link
                            to={link}
                            onClick={() => !n.read && markRead.mutate([n.id])}
                            className={cn('text-sm text-ink hover:text-wine hover:underline', !n.read && 'font-semibold')}
                          >
                            {n.title}
                          </Link>
                        ) : (
                          <span className={cn('text-sm text-ink', !n.read && 'font-semibold')}>{n.title}</span>
                        )}
                        <Badge>{NOTIFICATION_KIND_LABELS[n.kind] ?? n.kind}</Badge>
                        {n.resolved_at && <Badge tone="ok">Resuelta</Badge>}
                        {!n.read && <span className="sr-only">(sin leer)</span>}
                      </div>
                      {n.body && <p className="mt-0.5 text-sm text-zinc-600 [overflow-wrap:anywhere]">{n.body}</p>}
                      <p className="mt-1 text-xs text-zinc-500">{formatDateTime(n.created_at, fmt)}</p>
                    </div>
                    {n.read ? (
                      <IconButton label={`Marcar como no leída: ${n.title}`} onClick={() => markUnread.mutate(n.id)} disabled={markUnread.isPending}>
                        <Mail className="size-4" aria-hidden />
                      </IconButton>
                    ) : (
                      <IconButton
                        label={`Marcar como leída: ${n.title}`}
                        onClick={() => markRead.mutate([n.id], { onError: (e) => toast.error(e) })}
                        disabled={markRead.isPending}
                      >
                        <MailOpen className="size-4" aria-hidden />
                      </IconButton>
                    )}
                  </li>
                );
              })}
            </ul>
            <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.count} hrefFor={hrefFor} />
          </>
        )}
      </Panel>
    </>
  );
}
