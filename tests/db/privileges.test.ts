/**
 * Auditoría de privilegios de ejecución: qué funciones puede llamar cada rol
 * y qué reciben por defecto las funciones nuevas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t?.close());

interface FnPriv {
  schema: string;
  name: string;
  anon: boolean;
  auth: boolean;
  trig: boolean;
}

const PRIVATE_ALLOWLIST = [
  'accessible_branches',
  'accessible_warehouses',
  'add_business_days',
  'can_access_warehouse',
  'colleague_user_ids',
  'fail',
  'has_permission',
  'is_member',
  'is_platform_admin',
  'member_orgs',
  'orgs_with_permission',
  'storage_can',
  'storage_document_permission',
  'try_uuid',
];

async function privileges(): Promise<FnPriv[]> {
  return t.admin.query<FnPriv>(`
    select n.nspname as schema, p.proname as name,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as auth,
           p.prorettype = 'trigger'::regtype as trig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private')`);
}

describe('privilegios de funciones', () => {
  it('anon solo puede ejecutar la vista previa de invitaciones', async () => {
    const open = (await privileges()).filter((f) => f.anon).map((f) => `${f.schema}.${f.name}`);
    expect(open).toEqual(['public.get_invitation_preview']);
  });

  it('anon no tiene acceso al esquema private', async () => {
    const r = await t.admin.one<{ usage: boolean }>(`select has_schema_privilege('anon', 'private', 'usage') as usage`);
    expect(r.usage).toBe(false);
  });

  it('authenticated solo ejecuta las funciones privadas de la lista blanca', async () => {
    const open = (await privileges())
      .filter((f) => f.schema === 'private' && f.auth)
      .map((f) => f.name)
      .sort();
    expect(open).toEqual(PRIVATE_ALLOWLIST);
  });

  it('las funciones de datos demo y de borrado de servidor no son de la app', async () => {
    const all = await privileges();
    const find = (schema: string, name: string) => all.find((f) => f.schema === schema && f.name === name);
    expect(find('private', 'load_demo_data')?.auth).toBe(false);
    expect(find('public', 'purge_demo_organization')?.auth).toBe(false);
  });

  it('una función nueva no queda abierta a PUBLIC por defecto', async () => {
    await t.admin.query(`create function private.zz_probe() returns int language sql as 'select 1'`);
    await t.admin.query(`create function public.zz_probe() returns int language sql as 'select 1'`);
    const r = await t.admin.one<{ priv_auth: boolean; pub_anon: boolean; pub_auth: boolean }>(`
      select has_function_privilege('authenticated', 'private.zz_probe()', 'execute') as priv_auth,
             has_function_privilege('anon', 'public.zz_probe()', 'execute') as pub_anon,
             has_function_privilege('authenticated', 'public.zz_probe()', 'execute') as pub_auth`);
    await t.admin.query('drop function private.zz_probe()');
    await t.admin.query('drop function public.zz_probe()');
    expect(r.priv_auth).toBe(false);
    expect(r.pub_anon).toBe(false);
    // En public, las RPC nuevas quedan para usuarios autenticados (RLS y
    // require_permission deciden qué pueden hacer).
    expect(r.pub_auth).toBe(true);
  });
});
