import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { useOrg } from '@/features/org/OrgProvider';

export const USERS_TABS = [
  { to: '/usuarios', label: 'Usuarios', end: true },
  { to: '/usuarios/roles', label: 'Roles y permisos' },
];

export const PERMISSION_MODULE_LABELS: Record<string, string> = {
  dashboard: 'Panel',
  products: 'Productos',
  inventory: 'Inventario',
  warehouses: 'Depósitos y sucursales',
  purchases: 'Compras y proveedores',
  crm: 'Clientes',
  sales: 'Ventas',
  finance: 'Finanzas',
  reports: 'Reportes',
  users: 'Usuarios',
  settings: 'Configuración, auditoría y privacidad',
};

export function useMembers() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['members', orgId],
    queryFn: async () => unwrap(await supabase.rpc('get_organization_members', { p_organization_id: orgId })),
  });
}

/** Catálogo global de permisos (con su descripción) en el orden de la base. */
export function usePermissionCatalog() {
  return useQuery({
    queryKey: ['permission-catalog'],
    staleTime: Infinity,
    queryFn: async () => unwrap(await supabase.from('permissions').select('key, module, description, sort_order').order('sort_order')),
  });
}

/** Permisos de cada rol de la organización. */
export function useRolePermissions() {
  const { orgId } = useOrg();
  return useQuery({
    queryKey: ['role-permissions', orgId],
    queryFn: async () => {
      const rows = unwrap(await supabase.from('role_permissions').select('role_id, permission_key').eq('organization_id', orgId));
      const map = new Map<string, Set<string>>();
      for (const r of rows) {
        if (!map.has(r.role_id)) map.set(r.role_id, new Set());
        map.get(r.role_id)!.add(r.permission_key);
      }
      return map;
    },
  });
}

/**
 * ¿El rol tiene permisos que el usuario actual no tiene? La base aplica la
 * misma regla (no se puede otorgar ni asignar más de lo que uno tiene); acá
 * solo se usa para deshabilitar opciones y explicar por qué.
 */
export function exceedsMine(rolePerms: Set<string> | undefined, mine: ReadonlySet<string>): boolean {
  if (!rolePerms) return false;
  for (const p of rolePerms) if (!mine.has(p)) return true;
  return false;
}
