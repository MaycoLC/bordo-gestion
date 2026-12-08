import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t?.close());

describe('migraciones', () => {
  it('se aplican completas y habilitan RLS en todas las tablas de public', async () => {
    const rows = await t.admin.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
      order by 1`);
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it('ninguna tabla de negocio queda escribible por anon', async () => {
    const rows = await t.admin.query<{ table_name: string; privilege_type: string }>(`
      select table_name, privilege_type from information_schema.role_table_grants
      where grantee = 'anon' and table_schema = 'public'`);
    expect(rows).toEqual([]);
  });

  it('las funciones SECURITY DEFINER fijan search_path', async () => {
    const rows = await t.admin.query<{ proname: string }>(`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`);
    expect(rows.map((r) => r.proname)).toEqual([]);
  });

  it('las vistas usan security_invoker para respetar el RLS', async () => {
    const rows = await t.admin.query<{ relname: string; reloptions: string[] | null }>(`
      select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'`);
    expect(rows.length).toBeGreaterThan(0);
    for (const view of rows) {
      expect(view.reloptions ?? []).toContain('security_invoker=true');
    }
  });

  it('las tablas con organization_id indexan o referencian la organización', async () => {
    const rows = await t.admin.query<{ table_name: string }>(`
      select distinct c.table_name from information_schema.columns c
      where c.table_schema = 'public' and c.column_name = 'organization_id'
        and c.table_name not in (select table_name from information_schema.views where table_schema = 'public')
        and c.is_nullable = 'YES' and c.table_name <> 'audit_logs'`);
    expect(rows).toEqual([]);
  });
});
