import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { useOrg } from '@/features/org/OrgProvider';

/**
 * Catálogos chicos que se usan en selects. RLS ya limita lo visible (por
 * ejemplo, depósitos de las sucursales asignadas al usuario).
 */
const LOOKUP_STALE = 5 * 60_000;

export function useBranches() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['branches', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(await supabase.from('branches').select('*').eq('organization_id', orgId).is('deleted_at', null).order('name')),
  });
}

export function useWarehouses(options: { includeInactive?: boolean } = {}) {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['warehouses', orgId, options.includeInactive ?? false],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () => {
      let q = supabase.from('warehouses').select('*, branch:branches(name)').eq('organization_id', orgId).is('deleted_at', null).order('name');
      if (!options.includeInactive) q = q.eq('is_active', true);
      return unwrap(await q);
    },
  });
}

export function useLocations(warehouseId: string | undefined) {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['locations', orgId, warehouseId],
    enabled: Boolean(orgId && warehouseId),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('warehouse_locations')
          .select('*')
          .eq('organization_id', orgId)
          .eq('warehouse_id', warehouseId!)
          .is('deleted_at', null)
          .order('code'),
      ),
  });
}

export function useCategories() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['categories', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(await supabase.from('product_categories').select('*').eq('organization_id', orgId).is('deleted_at', null).order('name')),
  });
}

/** Nombre con jerarquía ("Herramientas › Eléctricas") para selects. */
export function categoryPath(
  id: string | null | undefined,
  all: Array<{ id: string; name: string; parent_id: string | null }> | undefined,
): string {
  if (!id || !all) return '';
  const byId = new Map(all.map((c) => [c.id, c]));
  const parts: string[] = [];
  let current = byId.get(id);
  let guard = 0;
  while (current && guard++ < 6) {
    parts.unshift(current.name);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return parts.join(' › ');
}

export function useBrands() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['brands', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () => unwrap(await supabase.from('brands').select('*').eq('organization_id', orgId).is('deleted_at', null).order('name')),
  });
}

export function useUnits() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['units', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(await supabase.from('units_of_measure').select('*').eq('organization_id', orgId).is('deleted_at', null).order('code')),
  });
}

export function useSupplierOptions() {
  const { orgId, can } = useOrg();
  return useQuery({
    queryKey: ['supplier-options', orgId],
    enabled: Boolean(orgId) && can('suppliers.read'),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('suppliers')
          .select('id, name, lead_time_days, payment_terms')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .is('deleted_at', null)
          .order('name'),
      ),
  });
}

export function useRoles() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['roles', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () => unwrap(await supabase.from('roles').select('*').eq('organization_id', orgId).order('name')),
  });
}

export function useFinanceCategories() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['finance-categories', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () =>
      unwrap(await supabase.from('finance_categories').select('*').eq('organization_id', orgId).is('deleted_at', null).order('name')),
  });
}

/** Nombres de usuarios de la organización (para "creado por", "asignado a"). */
export function useMemberNames() {
  const { orgId, can } = useOrg();
  return useQuery({
    queryKey: ['member-names', orgId],
    enabled: Boolean(orgId),
    staleTime: LOOKUP_STALE,
    queryFn: async () => {
      // Con users.read se obtiene la lista completa; si no, alcanza con los perfiles visibles (colegas).
      if (can('users.read')) {
        const rows = unwrap(await supabase.rpc('get_organization_members', { p_organization_id: orgId }));
        return new Map(rows.map((m) => [m.user_id, m.full_name || m.email]));
      }
      const rows = unwrap(await supabase.from('user_profiles').select('id, full_name'));
      return new Map(rows.map((p) => [p.id, p.full_name ?? 'Usuario']));
    },
  });
}
