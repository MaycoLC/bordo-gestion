/**
 * Datos de demostración y reportes sobre datos reales de la base.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, type Session, type TestDb } from './harness';
import { createOrg, type OrgFixture } from './fixtures';

let t: TestDb;
let real: OrgFixture;
let demoOrgId: string;
let s: Session;

beforeAll(async () => {
  t = await createTestDb();
  real = await createOrg(t, 'demo@usuario.test', 'Mi empresa real');
  s = real.adminSession;
  const demo = await s.rpc<{ id: string; is_demo: boolean; name: string }>('create_demo_organization');
  expect(demo.is_demo).toBe(true);
  demoOrgId = demo.id;
});
afterAll(() => t?.close());

describe('organización de demostración', () => {
  it('carga datos identificados como demo sin tocar la organización real', async () => {
    const counts = await s.one<Record<string, string>>(
      `select
        (select count(*) from public.products where organization_id = $1) as products,
        (select count(*) from public.suppliers where organization_id = $1) as suppliers,
        (select count(*) from public.customers where organization_id = $1) as customers,
        (select count(*) from public.branches where organization_id = $1) as branches,
        (select count(*) from public.warehouses where organization_id = $1) as warehouses,
        (select count(*) from public.sales_orders where organization_id = $1) as sales,
        (select count(*) from public.purchase_orders where organization_id = $1) as purchases,
        (select count(*) from public.inventory_movements where organization_id = $1) as movements,
        (select count(*) from public.products where organization_id = $2) as real_products`,
      [demoOrgId, real.orgId],
    );
    expect(Number(counts.products)).toBeGreaterThanOrEqual(25);
    expect(Number(counts.suppliers)).toBe(5);
    expect(Number(counts.customers)).toBe(12);
    expect(Number(counts.branches)).toBe(3);
    expect(Number(counts.warehouses)).toBe(4);
    expect(Number(counts.sales)).toBeGreaterThan(100);
    expect(Number(counts.purchases)).toBeGreaterThanOrEqual(4);
    expect(Number(counts.real_products)).toBe(0);
    const marked = await s.query(`select 1 from public.suppliers where organization_id = $1 and name not like '%(demo)'`, [demoOrgId]);
    expect(marked).toHaveLength(0);
  });

  it('mantiene la trazabilidad: cada saldo coincide con sus movimientos', async () => {
    const rows = await t.admin.query(`
      select b.id from public.inventory_balances b
      left join public.inventory_movements m on m.variant_id = b.variant_id and m.warehouse_id = b.warehouse_id
      group by b.id, b.on_hand having b.on_hand <> coalesce(sum(m.quantity), 0)`);
    expect(rows).toEqual([]);
  });

  it('los indicadores y reportes devuelven información de la base', async () => {
    const inv = await s.one<{ active_products: string; inventory_value: string }>(
      'select * from public.dashboard_inventory($1)',
      [demoOrgId],
    );
    expect(Number(inv.active_products)).toBeGreaterThan(20);
    expect(Number(inv.inventory_value)).toBeGreaterThan(0);

    const com = await s.one<{ sales_total: string; pending_sales_orders: string; pending_purchase_orders: string }>(
      'select * from public.dashboard_commercial($1, 30)',
      [demoOrgId],
    );
    expect(Number(com.sales_total)).toBeGreaterThan(0);
    expect(Number(com.pending_sales_orders)).toBeGreaterThan(0);
    expect(Number(com.pending_purchase_orders)).toBe(1);

    const today = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - 89 * 86_400_000).toISOString().slice(0, 10);
    const series = await s.query('select * from public.report_sales_by_period($1, $2, $3, $4)', [demoOrgId, from, today, 'week']);
    expect(series.length).toBeGreaterThan(10);
    const top = await s.query<{ units: string }>('select * from public.report_top_products($1, $2, $3, 5)', [demoOrgId, from, today]);
    expect(top).toHaveLength(5);
    expect(Number(top[0].units)).toBeGreaterThan(0);
    const profit = await s.one<{ revenue: string; cost_of_goods: string; operating_expenses: string }>(
      'select * from public.report_profitability($1, $2, $3)',
      [demoOrgId, from, today],
    );
    expect(Number(profit.revenue)).toBeGreaterThan(Number(profit.cost_of_goods));
    expect(Number(profit.operating_expenses)).toBeGreaterThan(0);
    for (const fn of [
      'report_inventory_valuation($1)',
      `report_inventory_rotation($1, '${from}', '${today}')`,
      `report_purchases_by_supplier($1, '${from}', '${today}')`,
      `report_movements_summary($1, '${from}', '${today}')`,
      `report_finance_by_month($1, '${from}', '${today}')`,
      'report_stock_evolution($1, 30)',
      'report_stale_products($1, 60)',
      'reorder_suggestions($1)',
    ]) {
      await expect(s.query(`select * from public.${fn}`, [demoOrgId]), fn).resolves.toBeDefined();
    }
    const search = await s.query<{ entity: string }>(`select * from public.search_global($1, 'arroz')`, [demoOrgId]);
    expect(search.map((r) => r.entity)).toContain('product');
    const expiry = await s.one<{ n: number }>('select public.refresh_expiry_alerts($1) as n', [demoOrgId]);
    expect(expiry.n).toBeGreaterThanOrEqual(0);
  });

  it('borra la organización demo completa y se niega a borrar una real', async () => {
    const msg = await errorOf(s.rpc('delete_demo_organization', { p_organization_id: real.orgId }));
    expect(msg).toMatch(/demostración/);
    await s.rpc('delete_demo_organization', { p_organization_id: demoOrgId });
    const left = await t.admin.one<{ n: string }>(
      `select (select count(*) from public.inventory_movements where organization_id = $1)
            + (select count(*) from public.products where organization_id = $1)
            + (select count(*) from public.organizations where id = $1) as n`,
      [demoOrgId],
    );
    expect(Number(left.n)).toBe(0);
    // La protección de inmutabilidad vuelve a estar activa después del borrado.
    const guard = await errorOf(t.admin.query('delete from public.audit_logs'));
    expect(guard).toMatch(/inmutables/);
  });
});
