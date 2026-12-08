/**
 * Bajas de depósitos y sucursales: no se puede retirar un depósito con stock
 * ni una sucursal con depósitos vigentes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, key, type TestDb } from './harness';
import { createOrg, createProduct, stockIn, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'bajas@deposito.test', 'Bajas SA');
});
afterAll(() => t?.close());

async function newWarehouse(code: string): Promise<string> {
  const w = await org.adminSession.one<{ id: string }>(
    'insert into public.warehouses (organization_id, branch_id, name, code) values ($1, $2, $3, $4) returning id',
    [org.orgId, org.branchId, `Depósito ${code}`, code],
  );
  return w.id;
}

describe('bajas de depósitos', () => {
  it('no permite dar de baja ni desactivar un depósito con stock', async () => {
    const wh = await newWarehouse('CON-STOCK');
    const p = await createProduct(org.adminSession, org.orgId, 'BAJA-1');
    await stockIn(org.adminSession, org.orgId, p.variantId, wh, 3);

    expect(await errorOf(org.adminSession.query('update public.warehouses set deleted_at = now() where id = $1', [wh]))).toMatch(/tiene stock/);
    expect(await errorOf(org.adminSession.query('update public.warehouses set is_active = false where id = $1', [wh]))).toMatch(/tiene stock/);

    // Vaciado con un movimiento trazable, la baja procede.
    await org.adminSession.rpc('register_stock_movement', {
      p_organization_id: org.orgId,
      p_variant_id: p.variantId,
      p_warehouse_id: wh,
      p_movement_type: 'adjustment_out',
      p_quantity: 3,
      p_idempotency_key: key(),
      p_reason: 'Cierre del depósito',
    });
    await org.adminSession.query('update public.warehouses set deleted_at = now() where id = $1', [wh]);
    const row = await t.admin.one<{ deleted_at: string | null }>('select deleted_at from public.warehouses where id = $1', [wh]);
    expect(row.deleted_at).not.toBeNull();
  });

  it('no permite retirar un depósito con documentos abiertos', async () => {
    const wh = await newWarehouse('CON-DOCS');
    await org.adminSession.rpc('create_stock_count', { p_organization_id: org.orgId, p_warehouse_id: wh });
    expect(await errorOf(org.adminSession.query('update public.warehouses set is_active = false where id = $1', [wh]))).toMatch(/abiertos/);
  });

  it('permite editar datos sin retirar aunque tenga stock', async () => {
    const wh = await newWarehouse('EDIT');
    const p = await createProduct(org.adminSession, org.orgId, 'BAJA-2');
    await stockIn(org.adminSession, org.orgId, p.variantId, wh, 1);
    await org.adminSession.query("update public.warehouses set name = 'Renombrado' where id = $1", [wh]);
    const row = await t.admin.one<{ name: string }>('select name from public.warehouses where id = $1', [wh]);
    expect(row.name).toBe('Renombrado');
  });
});

describe('bajas de sucursales', () => {
  it('no permite dar de baja una sucursal con depósitos vigentes', async () => {
    expect(await errorOf(org.adminSession.query('update public.branches set deleted_at = now() where id = $1', [org.branchId]))).toMatch(/tiene depósitos/);
  });

  it('permite dar de baja una sucursal vacía', async () => {
    const b = await org.adminSession.one<{ id: string }>(
      "insert into public.branches (organization_id, name, code) values ($1, 'Vacía', 'VAC') returning id",
      [org.orgId],
    );
    await org.adminSession.query('update public.branches set deleted_at = now() where id = $1', [b.id]);
    const row = await t.admin.one<{ deleted_at: string | null }>('select deleted_at from public.branches where id = $1', [b.id]);
    expect(row.deleted_at).not.toBeNull();
  });
});
