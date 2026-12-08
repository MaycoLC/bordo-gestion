import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { defaultFormat, type FormatOptions } from '@/lib/format';
import type { Tables } from '@/types/database';
import type { ModuleKey, Permission } from '@/app/permissions';
import { useAuth } from '@/features/auth/AuthProvider';

export interface OrgSummary {
  organization_id: string;
  name: string;
  logo_path: string | null;
  is_demo: boolean;
  role_key: string;
  role_name: string;
  currency: string;
  timezone: string;
  locale: string;
}

interface OrgState {
  orgs: OrgSummary[];
  org: OrgSummary | null;
  orgId: string;
  permissions: ReadonlySet<string>;
  settings: Tables<'organization_settings'> | null;
  fmt: FormatOptions;
  loading: boolean;
  error: unknown;
  can: (permission: Permission) => boolean;
  canAny: (...permissions: Permission[]) => boolean;
  moduleEnabled: (module: ModuleKey) => boolean;
  switchOrg: (id: string) => void;
  refresh: () => Promise<void>;
}

const OrgContext = createContext<OrgState | null>(null);
const STORAGE_KEY = 'bordo.org';

export function OrgProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));

  const orgsQuery = useQuery({
    queryKey: ['my-orgs', user?.id],
    enabled: Boolean(user),
    queryFn: async () => unwrap(await supabase.rpc('get_my_organizations')) as OrgSummary[],
  });
  const orgs = useMemo(() => orgsQuery.data ?? [], [orgsQuery.data]);

  const org = useMemo(() => orgs.find((o) => o.organization_id === selected) ?? orgs[0] ?? null, [orgs, selected]);
  const orgId = org?.organization_id ?? '';

  const permsQuery = useQuery({
    queryKey: ['my-permissions', orgId],
    enabled: Boolean(orgId),
    queryFn: async () => unwrap(await supabase.rpc('get_my_permissions', { p_organization_id: orgId })),
  });

  const settingsQuery = useQuery({
    queryKey: ['org-settings', orgId],
    enabled: Boolean(orgId),
    queryFn: async () =>
      unwrap(await supabase.from('organization_settings').select('*').eq('organization_id', orgId).single()),
  });

  useEffect(() => {
    if (!orgId) return;
    localStorage.setItem(STORAGE_KEY, orgId);
    void supabase.rpc('touch_last_access', { p_organization_id: orgId });
  }, [orgId]);

  const permissions = useMemo(() => new Set(permsQuery.data ?? []), [permsQuery.data]);
  const settings = settingsQuery.data ?? null;

  const switchOrg = useCallback(
    (id: string) => {
      setSelected(id);
      // Evita mostrar datos de la organización anterior.
      qc.removeQueries({ predicate: (q) => !['my-orgs', 'my-profile'].includes(String(q.queryKey[0])) });
    },
    [qc],
  );

  const value = useMemo<OrgState>(
    () => ({
      orgs,
      org,
      orgId,
      permissions,
      settings,
      fmt: org ? { locale: org.locale, currency: org.currency, timeZone: org.timezone } : defaultFormat,
      loading: orgsQuery.isPending || (Boolean(orgId) && (permsQuery.isPending || settingsQuery.isPending)),
      error: orgsQuery.error ?? permsQuery.error ?? settingsQuery.error,
      can: (p) => permissions.has(p),
      canAny: (...ps) => ps.some((p) => permissions.has(p)),
      moduleEnabled: (m) => (settings ? settings.enabled_modules.includes(m) : true),
      switchOrg,
      refresh: async () => {
        await qc.invalidateQueries({ queryKey: ['my-orgs'] });
        await qc.invalidateQueries({ queryKey: ['my-permissions'] });
        await qc.invalidateQueries({ queryKey: ['org-settings'] });
      },
    }),
    [orgs, org, orgId, permissions, settings, orgsQuery.isPending, orgsQuery.error, permsQuery.isPending, permsQuery.error, settingsQuery.isPending, settingsQuery.error, switchOrg, qc],
  );

  return <OrgContext value={value}>{children}</OrgContext>;
}

export function useOrg(): OrgState {
  const ctx = use(OrgContext);
  if (!ctx) throw new Error('useOrg fuera de OrgProvider');
  return ctx;
}
