import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { useOrg } from '@/features/org/OrgProvider';
import { useAuth } from '@/features/auth/AuthProvider';
import type { Tables } from '@/types/database';

export type NotificationRow = Pick<
  Tables<'notifications'>,
  'id' | 'kind' | 'severity' | 'title' | 'body' | 'link' | 'created_at' | 'resolved_at'
> & { read: boolean };

export const NOTIFICATION_KIND_LABELS: Record<string, string> = {
  low_stock: 'Stock bajo',
  out_of_stock: 'Sin stock',
  pending_order: 'Pedido pendiente',
  pending_purchase: 'Compra pendiente',
  expiry: 'Vencimiento',
  important_change: 'Cambio importante',
  suspicious_activity: 'Actividad inusual',
  system_error: 'Error del sistema',
  info: 'Información',
};

/** Link interno seguro: la base ya lo valida, se vuelve a chequear en el cliente. */
export function safeInternalLink(link: string | null): string | null {
  return link && /^\/[A-Za-z0-9/_?=&%.-]*$/.test(link) && !link.startsWith('//') ? link : null;
}

export function useNotifications(options: { limit?: number; onlyUnread?: boolean; includeResolved?: boolean } = {}) {
  const { orgId } = useOrg();
  const { user } = useAuth();
  const limit = options.limit ?? 30;
  return useQuery({
    queryKey: ['notifications', orgId, limit, options.onlyUnread ?? false, options.includeResolved ?? true],
    enabled: Boolean(orgId && user),
    refetchInterval: 60_000, // respaldo si Realtime no está habilitado
    queryFn: async (): Promise<NotificationRow[]> => {
      let q = supabase
        .from('notifications')
        .select('id, kind, severity, title, body, link, created_at, resolved_at, notification_reads(read_at)')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (options.includeResolved === false) q = q.is('resolved_at', null);
      const rows = unwrap(await q);
      const mapped = rows.map(({ notification_reads, ...n }) => ({ ...n, read: notification_reads.length > 0 }));
      return options.onlyUnread ? mapped.filter((n) => !n.read) : mapped;
    },
  });
}

/** Suscripción en vivo: invalida la lista cuando llega una notificación nueva. */
export function useNotificationsRealtime() {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  useEffect(() => {
    if (!orgId) return;
    const channel = supabase
      .channel(`notifications:${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `organization_id=eq.${orgId}` },
        () => void qc.invalidateQueries({ queryKey: ['notifications', orgId] }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [orgId, qc]);
}

export function useMarkRead() {
  const { orgId } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!user || ids.length === 0) return;
      unwrap(
        await supabase
          .from('notification_reads')
          .upsert(ids.map((id) => ({ notification_id: id, user_id: user.id })), {
            onConflict: 'notification_id,user_id',
            ignoreDuplicates: true,
          }),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications', orgId] }),
  });
}

export function useMarkAllRead() {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('mark_all_notifications_read', { p_organization_id: orgId })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications', orgId] }),
  });
}
