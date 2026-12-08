/**
 * Funciones reservadas a procesos de servidor (service_role).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, type TestDb } from './harness';
import { createOrg, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'real@server.test', 'Empresa real');
});
afterAll(() => t?.close());

const asService = (sql: string, params: unknown[] = []) =>
  t.db.transaction(async (tx) => {
    await tx.query('set local role service_role');
    return (await tx.query(sql, params)).rows;
  });

describe('borrado de demos desde el servidor', () => {
  it('ningún usuario de la app puede ejecutar el borrado de servidor', async () => {
    const msg = await errorOf(org.adminSession.query('select public.purge_demo_organization($1)', [org.orgId]));
    expect(msg).toMatch(/permission denied/);
  });

  it('service_role borra una demo completa y se niega con una organización real', async () => {
    expect(await errorOf(asService('select public.purge_demo_organization($1)', [org.orgId]))).toMatch(/demostración/);

    const demo = await org.adminSession.rpc<{ id: string }>('create_demo_organization');
    const before = await t.admin.one<{ n: number }>('select count(*)::int as n from public.inventory_movements where organization_id = $1', [demo.id]);
    expect(before.n).toBeGreaterThan(0);
    await asService('select public.purge_demo_organization($1)', [demo.id]);
    const after = await t.admin.query('select 1 from public.organizations where id = $1', [demo.id]);
    expect(after).toHaveLength(0);
    const real = await t.admin.query('select 1 from public.organizations where id = $1', [org.orgId]);
    expect(real).toHaveLength(1);
  });
});

describe('invitaciones', () => {
  it('registra el envío del email sin exponer la columna a la app', async () => {
    const cols = await t.admin.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'invitations' and column_name = 'email_sent_at'`,
    );
    expect(cols).toHaveLength(1);
    const msg = await errorOf(org.adminSession.query('update public.invitations set email_sent_at = now()'));
    expect(msg).toMatch(/permission denied/);
  });
});
