/**
 * Guardado atómico de órdenes de compra y pedidos (cabecera + renglones) y
 * columnas protegidas frente a escrituras directas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, key, type TestDb } from './harness';
import { addMember, createOrg, createProduct, stockIn, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;
let supplierId: string;
let customerId: string;
let p1: { productId: string; variantId: string };
let p2: { productId: string; variantId: string };

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'docs@empresa.test', 'Documentos SA');
  supplierId = (
    await org.adminSession.one<{ id: string }>("insert into public.suppliers (organization_id, name) values ($1, 'Proveedor Uno') returning id", [org.orgId])
  ).id;
  customerId = (
    await org.adminSession.one<{ id: string }>("insert into public.customers (organization_id, name) values ($1, 'Cliente Uno') returning id", [org.orgId])
  ).id;
  p1 = await createProduct(org.adminSession, org.orgId, 'DOC-1', { cost: 100, price: 200 });
  p2 = await createProduct(org.adminSession, org.orgId, 'DOC-2', { cost: 50, price: 90 });
});
afterAll(() => t?.close());

describe('save_purchase_order', () => {
  it('crea la orden con sus renglones y calcula totales', async () => {
    const po = await org.adminSession.rpc<{ id: string; number: string; status: string; total: string; currency: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId, status: 'quote_requested' },
      p_items: [
        { variant_id: p1.variantId, quantity: 10, unit_cost: 100, tax_rate: 21 },
        { variant_id: p2.variantId, quantity: 4 },
      ],
    });
    expect(po.number).toMatch(/^OC-\d{6}$/);
    expect(po.status).toBe('quote_requested');
    // 10 × 100 + 4 × 50 (costo del producto) = 1200; IVA 21 % = 252.
    expect(Number(po.total)).toBe(1452);
  });

  it('sincroniza renglones al editar: actualiza, agrega y quita', async () => {
    const po = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 1, unit_cost: 10 }],
    });
    const [item] = await org.adminSession.query<{ id: string }>('select id from public.purchase_order_items where purchase_order_id = $1', [po.id]);
    await org.adminSession.rpc('save_purchase_order', {
      p_organization_id: org.orgId,
      p_purchase_order_id: po.id,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId, notes: 'Urgente' },
      p_items: [{ variant_id: p2.variantId, quantity: 3, unit_cost: 20 }],
    });
    const items = await org.adminSession.query<{ id: string; variant_id: string; quantity: string }>(
      'select id, variant_id, quantity from public.purchase_order_items where purchase_order_id = $1',
      [po.id],
    );
    expect(items).toHaveLength(1);
    expect(items[0].id).not.toBe(item.id);
    expect(items[0].variant_id).toBe(p2.variantId);
  });

  it('es atómico: si un renglón es inválido no queda la orden creada', async () => {
    const before = await t.admin.one<{ n: string }>('select count(*) as n from public.purchase_orders where organization_id = $1', [org.orgId]);
    const msg = await errorOf(
      org.adminSession.rpc('save_purchase_order', {
        p_organization_id: org.orgId,
        p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
        p_items: [
          { variant_id: p1.variantId, quantity: 2 },
          { variant_id: p2.variantId, quantity: 0 },
        ],
      }),
    );
    expect(msg).toMatch(/mayor a cero/);
    const after = await t.admin.one<{ n: string }>('select count(*) as n from public.purchase_orders where organization_id = $1', [org.orgId]);
    expect(after.n).toBe(before.n);
  });

  it('no permite emitir ni editar una orden emitida', async () => {
    const po = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId, status: 'ordered' },
      p_items: [{ variant_id: p1.variantId, quantity: 1 }],
    }).catch(() => null);
    expect(po).toBeNull();

    const draft = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 1 }],
    });
    await org.adminSession.rpc('set_purchase_order_status', { p_purchase_order_id: draft.id, p_status: 'ordered' });
    const msg = await errorOf(
      org.adminSession.rpc('save_purchase_order', {
        p_organization_id: org.orgId,
        p_purchase_order_id: draft.id,
        p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
        p_items: [{ variant_id: p1.variantId, quantity: 99 }],
      }),
    );
    expect(msg).toMatch(/emitida/);
  });

  it('las columnas de aprobación y recepción no se escriben directamente', async () => {
    const draft = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 5 }],
    });
    expect(await errorOf(org.adminSession.query('update public.purchase_orders set approved_by = auth.uid() where id = $1', [draft.id]))).toMatch(
      /permission denied/,
    );
    expect(
      await errorOf(org.adminSession.query('update public.purchase_order_items set quantity_received = 5 where purchase_order_id = $1', [draft.id])),
    ).toMatch(/permission denied/);
  });
});

describe('borrado de borradores', () => {
  it('elimina una orden en borrador con sus renglones, pero no una emitida', async () => {
    const draft = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 2 }],
    });
    await org.adminSession.query('delete from public.purchase_orders where id = $1', [draft.id]);
    const left = await t.admin.query('select 1 from public.purchase_order_items where purchase_order_id = $1', [draft.id]);
    expect(left).toHaveLength(0);

    const emitted = await org.adminSession.rpc<{ id: string }>('save_purchase_order', {
      p_organization_id: org.orgId,
      p_header: { supplier_id: supplierId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 2 }],
    });
    await org.adminSession.rpc('set_purchase_order_status', { p_purchase_order_id: emitted.id, p_status: 'ordered' });
    await org.adminSession.query('delete from public.purchase_orders where id = $1', [emitted.id]);
    const still = await t.admin.query('select 1 from public.purchase_orders where id = $1', [emitted.id]);
    expect(still).toHaveLength(1);
  });
});

describe('save_sales_order', () => {
  it('crea el presupuesto con precio por defecto y descuento por renglón', async () => {
    const so = await org.adminSession.rpc<{ id: string; status: string; subtotal: string; discount_total: string; total: string }>(
      'save_sales_order',
      {
        p_organization_id: org.orgId,
        p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
        p_items: [
          { variant_id: p1.variantId, quantity: 2, discount_pct: 10 },
          { variant_id: p2.variantId, quantity: 1, unit_price: 100, tax_rate: 0 },
        ],
      },
    );
    expect(so.status).toBe('quote');
    // 2 × 200 = 400 − 10 % = 360 (+21 % = 75,60) ; 1 × 100 sin IVA.
    expect(Number(so.subtotal)).toBe(500);
    expect(Number(so.discount_total)).toBe(40);
    expect(Number(so.total)).toBe(535.6);
  });

  it('no se puede editar un pedido confirmado', async () => {
    const so = await org.adminSession.rpc<{ id: string }>('save_sales_order', {
      p_organization_id: org.orgId,
      p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p1.variantId, quantity: 1 }],
    });
    await stockIn(org.adminSession, org.orgId, p1.variantId, org.warehouseId, 10);
    await org.adminSession.rpc('confirm_sales_order', { p_sales_order_id: so.id });
    const msg = await errorOf(
      org.adminSession.rpc('save_sales_order', {
        p_organization_id: org.orgId,
        p_sales_order_id: so.id,
        p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
        p_items: [{ variant_id: p1.variantId, quantity: 5 }],
      }),
    );
    expect(msg).toMatch(/confirmado/);
  });

  it('un vendedor no puede fijar el costo ni lo entregado', async () => {
    const seller = await addMember(t, org, 'vende@empresa.test', 'seller');
    const so = await seller.session.rpc<{ id: string }>('save_sales_order', {
      p_organization_id: org.orgId,
      p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p2.variantId, quantity: 1 }],
    });
    expect(
      await errorOf(seller.session.query('update public.sales_order_items set unit_cost = 0 where sales_order_id = $1', [so.id])),
    ).toMatch(/permission denied/);
    expect(await errorOf(seller.session.query("update public.sales_orders set status = 'shipped' where id = $1", [so.id]))).toMatch(
      /permission denied/,
    );
  });

  it('no acepta productos de otra organización', async () => {
    const other = await createOrg(t, 'otra@empresa.test', 'Otra SA');
    const foreign = await createProduct(other.adminSession, other.orgId, 'AJENO-1');
    const msg = await errorOf(
      org.adminSession.rpc('save_sales_order', {
        p_organization_id: org.orgId,
        p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
        p_items: [{ variant_id: foreign.variantId, quantity: 1 }],
      }),
    );
    expect(msg).toMatch(/no existe en esta organización/);
  });
});

describe('idempotencia de entregas', () => {
  it('reintentar una entrega parcial con la misma clave no vuelve a entregar', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'SHIP-IDEM');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 10);
    const so = await org.adminSession.rpc<{ id: string }>('save_sales_order', {
      p_organization_id: org.orgId,
      p_header: { customer_id: customerId, warehouse_id: org.warehouseId },
      p_items: [{ variant_id: p.variantId, quantity: 6 }],
    });
    await org.adminSession.rpc('confirm_sales_order', { p_sales_order_id: so.id });
    const [item] = await org.adminSession.query<{ id: string }>('select id from public.sales_order_items where sales_order_id = $1', [so.id]);
    const shipKey = key('ship');
    await org.adminSession.rpc('ship_sales_order', { p_sales_order_id: so.id, p_idempotency_key: shipKey, p_items: [{ item_id: item.id, quantity: 2 }] });
    // Reintento (por ejemplo, la respuesta se perdió y el cliente reenvía), incluso sin ítems.
    await org.adminSession.rpc('ship_sales_order', { p_sales_order_id: so.id, p_idempotency_key: shipKey, p_items: [{ item_id: item.id, quantity: 2 }] });
    await org.adminSession.rpc('ship_sales_order', { p_sales_order_id: so.id, p_idempotency_key: shipKey });

    const row = await t.admin.one<{ quantity_shipped: string }>('select quantity_shipped from public.sales_order_items where id = $1', [item.id]);
    expect(Number(row.quantity_shipped)).toBe(2);
    const b = await t.admin.one<{ on_hand: string; reserved: string }>(
      'select on_hand, reserved from public.inventory_balances where variant_id = $1 and warehouse_id = $2',
      [p.variantId, org.warehouseId],
    );
    expect([Number(b.on_hand), Number(b.reserved)]).toEqual([8, 4]);
  });
});
