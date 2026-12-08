/**
 * Aislamiento multiempresa: un usuario nunca ve ni modifica datos de otra
 * organización, aunque conozca los UUID y llame directo a la API.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, key, type TestDb } from './harness';
import { createOrg, createProduct, stockIn, type OrgFixture } from './fixtures';

let t: TestDb;
let a: OrgFixture;
let b: OrgFixture;
let productB: { productId: string; variantId: string };
let customerB: string;

beforeAll(async () => {
  t = await createTestDb();
  a = await createOrg(t, 'ana@empresa-a.test', 'Empresa A');
  b = await createOrg(t, 'beto@empresa-b.test', 'Empresa B');
  productB = await createProduct(b.adminSession, b.orgId, 'B-001');
  await stockIn(b.adminSession, b.orgId, productB.variantId, b.warehouseId, 50);
  customerB = (
    await b.adminSession.one<{ id: string }>(
      `insert into public.customers (organization_id, name, email) values ($1, 'Cliente secreto B', 'b@cliente.test') returning id`,
      [b.orgId],
    )
  ).id;
});
afterAll(() => t?.close());

describe('aislamiento entre organizaciones', () => {
  it('cada usuario ve solo su organización', async () => {
    const orgsA = await a.adminSession.query<{ id: string }>('select id from public.organizations');
    expect(orgsA.map((o) => o.id)).toEqual([a.orgId]);
  });

  it('no lista productos, clientes, saldos ni movimientos de otra organización', async () => {
    for (const table of ['products', 'product_variants', 'customers', 'inventory_balances', 'inventory_movements', 'audit_logs', 'roles', 'warehouses']) {
      const rows = await a.adminSession.query(`select 1 from public.${table} where organization_id = $1`, [b.orgId]);
      expect(rows, table).toHaveLength(0);
    }
    const view = await a.adminSession.query('select 1 from public.v_product_stock where organization_id = $1', [b.orgId]);
    expect(view).toHaveLength(0);
  });

  it('no puede insertar registros en otra organización', async () => {
    const msg = await errorOf(
      a.adminSession.query(`insert into public.products (organization_id, sku, name) values ($1, 'X-1', 'Intruso')`, [b.orgId]),
    );
    expect(msg).toMatch(/row-level security/);
  });

  it('no puede modificar ni borrar registros de otra organización (0 filas afectadas)', async () => {
    const updated = await a.adminSession.query(`update public.products set name = 'hackeado' where id = $1 returning id`, [productB.productId]);
    expect(updated).toHaveLength(0);
    const check = await b.adminSession.one<{ name: string }>('select name from public.products where id = $1', [productB.productId]);
    expect(check.name).toBe('Producto B-001');
  });

  it('no puede mover un registro propio a otra organización', async () => {
    const own = await createProduct(a.adminSession, a.orgId, 'A-MOVE');
    const msg = await errorOf(
      a.adminSession.query('update public.products set organization_id = $1 where id = $2', [b.orgId, own.productId]),
    );
    expect(msg).toMatch(/row-level security|organización/);
  });

  it('las claves foráneas compuestas impiden enlazar un cliente ajeno a un pedido propio', async () => {
    const msg = await errorOf(
      a.adminSession.query(
        `insert into public.sales_orders (organization_id, customer_id, warehouse_id) values ($1, $2, $3)`,
        [a.orgId, customerB, a.warehouseId],
      ),
    );
    expect(msg).toMatch(/foreign key/);
  });

  it('las RPC rechazan operar sobre stock de otra organización', async () => {
    const msg = await errorOf(
      a.adminSession.rpc('register_stock_movement', {
        p_organization_id: b.orgId,
        p_variant_id: productB.variantId,
        p_warehouse_id: b.warehouseId,
        p_movement_type: 'manual_out',
        p_quantity: 10,
        p_idempotency_key: key(),
        p_reason: 'robo',
      }),
    );
    expect(msg).toMatch(/permiso/);
    const msg2 = await errorOf(
      a.adminSession.rpc('register_stock_movement', {
        p_organization_id: a.orgId,
        p_variant_id: productB.variantId,
        p_warehouse_id: a.warehouseId,
        p_movement_type: 'manual_in',
        p_quantity: 10,
        p_idempotency_key: key(),
      }),
    );
    expect(msg2).toMatch(/no existe|dado de baja/);
  });

  it('los reportes y la búsqueda solo devuelven datos propios', async () => {
    const found = await a.adminSession.query(`select * from public.search_global($1, 'secreto')`, [b.orgId]);
    expect(found).toHaveLength(0);
    const inv = await a.adminSession.one<{ active_products: string }>('select * from public.dashboard_inventory($1)', [b.orgId]);
    expect(Number(inv.active_products)).toBe(0);
  });

  it('get_organization_members y get_my_permissions no filtran datos ajenos', async () => {
    const msg = await errorOf(a.adminSession.query('select * from public.get_organization_members($1)', [b.orgId]));
    expect(msg).toMatch(/permiso/);
    const perms = await a.adminSession.one<{ p: string[] }>('select public.get_my_permissions($1) as p', [b.orgId]);
    expect(perms.p).toEqual([]);
  });

  it('un usuario anónimo no lee ninguna tabla', async () => {
    const msg = await errorOf(t.anon.query('select * from public.products'));
    expect(msg).toMatch(/permission denied/);
    const msg2 = await errorOf(t.anon.query('select * from public.organizations'));
    expect(msg2).toMatch(/permission denied/);
  });

  it('una organización suspendida deja de ser accesible para sus miembros', async () => {
    const platform = await t.createUser('root@plataforma.test');
    await t.admin.query('insert into public.platform_admins (user_id) values ($1)', [platform.id]);
    await t.as(platform).rpc('platform_set_organization_status', { p_organization_id: b.orgId, p_status: 'suspended' });
    const rows = await b.adminSession.query('select 1 from public.products where organization_id = $1', [b.orgId]);
    expect(rows).toHaveLength(0);
    // El superadministrador ve la organización (metadatos), no sus productos.
    const platformProducts = await t.as(platform).query('select 1 from public.products');
    expect(platformProducts).toHaveLength(0);
    await t.as(platform).rpc('platform_set_organization_status', { p_organization_id: b.orgId, p_status: 'active' });
  });
});
