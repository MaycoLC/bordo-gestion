/**
 * Integridad de inventario: atomicidad, trazabilidad, idempotencia,
 * inmutabilidad y flujos de documentos (compras, ventas, transferencias,
 * conteos y devoluciones).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, key, type TestDb } from './harness';
import { balance, createOrg, createProduct, stockIn, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'stock@deposito.test', 'Depósito SA');
});
afterAll(() => t?.close());

/** Invariante: para cada saldo, on_hand = suma de sus movimientos. */
async function assertTraceability(): Promise<void> {
  const rows = await t.admin.query<{ variant_id: string; on_hand: string; total: string }>(`
    select b.variant_id, b.on_hand, coalesce(sum(m.quantity), 0) as total
    from public.inventory_balances b
    left join public.inventory_movements m on m.variant_id = b.variant_id and m.warehouse_id = b.warehouse_id
    group by b.id, b.variant_id, b.on_hand
    having b.on_hand <> coalesce(sum(m.quantity), 0)`);
  expect(rows).toEqual([]);
}

describe('movimientos', () => {
  it('cada cambio de stock deja un movimiento con saldo resultante', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'MOV-1');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 40, 50);
    await org.adminSession.rpc('register_stock_movement', {
      p_organization_id: org.orgId,
      p_variant_id: p.variantId,
      p_warehouse_id: org.warehouseId,
      p_movement_type: 'loss',
      p_quantity: 5,
      p_idempotency_key: key(),
      p_reason: 'Rotura en estantería',
    });
    const movs = await org.adminSession.query<{ movement_type: string; quantity: string; balance_after: string; unit_cost: string }>(
      'select movement_type, quantity, balance_after, unit_cost from public.inventory_movements where variant_id = $1 order by created_at',
      [p.variantId],
    );
    expect(movs.map((m) => [m.movement_type, Number(m.quantity), Number(m.balance_after)])).toEqual([
      ['initial', 40, 40],
      ['loss', -5, 35],
    ]);
    expect(Number(movs[1].unit_cost)).toBe(50); // la salida se valoriza al costo promedio
    await assertTraceability();
  });

  it('rechaza salidas mayores al stock (sin stock negativo por defecto)', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'MOV-2');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 3);
    const msg = await errorOf(
      org.adminSession.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: p.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'manual_out',
        p_quantity: 4,
        p_idempotency_key: key(),
        p_reason: 'Venta mostrador',
      }),
    );
    expect(msg).toMatch(/Stock insuficiente/);
    expect((await balance(org.adminSession, p.variantId, org.warehouseId)).on_hand).toBe(3);
  });

  it('exige motivo para ajustes, pérdidas y salidas manuales', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'MOV-3');
    const msg = await errorOf(
      org.adminSession.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: p.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'adjustment_in',
        p_quantity: 4,
        p_idempotency_key: key(),
      }),
    );
    expect(msg).toMatch(/motivo/);
  });

  it('la misma clave de idempotencia no duplica el movimiento', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'MOV-4');
    const k = key('dup');
    const args = {
      p_organization_id: org.orgId,
      p_variant_id: p.variantId,
      p_warehouse_id: org.warehouseId,
      p_movement_type: 'manual_in',
      p_quantity: 10,
      p_idempotency_key: k,
    };
    const first = await org.adminSession.rpc<{ id: string }>('register_stock_movement', args);
    const second = await org.adminSession.rpc<{ id: string }>('register_stock_movement', args);
    expect(second.id).toBe(first.id);
    expect((await balance(org.adminSession, p.variantId, org.warehouseId)).on_hand).toBe(10);
  });

  it('los movimientos son inmutables, incluso para el superusuario', async () => {
    const msg = await errorOf(t.admin.query('update public.inventory_movements set quantity = 999'));
    expect(msg).toMatch(/inmutables/);
    const msg2 = await errorOf(t.admin.query('delete from public.inventory_movements'));
    expect(msg2).toMatch(/inmutables/);
  });

  it('el saldo no se puede modificar sin movimiento, ni siquiera con service_role', async () => {
    const msg = await errorOf(t.admin.query('update public.inventory_balances set on_hand = on_hand + 1'));
    expect(msg).toMatch(/registrando un movimiento/);
    await t.db.exec('set role service_role');
    try {
      const msg2 = await errorOf(t.db.query('update public.inventory_balances set on_hand = on_hand + 1'));
      expect(msg2).toMatch(/registrando un movimiento/);
    } finally {
      await t.db.exec('reset role');
    }
  });

  it('calcula el costo promedio ponderado en las entradas', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'MOV-5');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 10, 100);
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 30, 200);
    const b = await org.adminSession.one<{ avg_cost: string }>(
      'select avg_cost from public.inventory_balances where variant_id = $1',
      [p.variantId],
    );
    expect(Number(b.avg_cost)).toBe(175);
  });
});

describe('ventas: reserva, entrega y devolución', () => {
  it('confirmar reserva stock, entregar lo descuenta y devolver lo reingresa', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'VTA-1', { price: 300, cost: 120 });
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 20, 120);
    const customer = await org.adminSession.one<{ id: string }>(
      `insert into public.customers (organization_id, name) values ($1, 'Cliente Ventas') returning id`,
      [org.orgId],
    );
    const so = await org.adminSession.one<{ id: string }>(
      'insert into public.sales_orders (organization_id, customer_id, warehouse_id) values ($1, $2, $3) returning id',
      [org.orgId, customer.id, org.warehouseId],
    );
    const item = await org.adminSession.one<{ id: string; unit_price: string }>(
      'insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity) values ($1, $2, $3, 8) returning id, unit_price',
      [org.orgId, so.id, p.variantId],
    );
    expect(Number(item.unit_price)).toBe(300); // precio por defecto del producto

    const totals = await org.adminSession.one<{ subtotal: string; total: string }>(
      'select subtotal, total from public.sales_orders where id = $1',
      [so.id],
    );
    expect(Number(totals.subtotal)).toBe(2400);
    expect(Number(totals.total)).toBe(2904); // + 21 %

    await org.adminSession.rpc('confirm_sales_order', { p_sales_order_id: so.id });
    let b = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect([b.on_hand, b.reserved, b.available]).toEqual([20, 8, 12]);

    // Un pedido confirmado ya no se edita.
    const msg = await errorOf(
      org.adminSession.query('update public.sales_order_items set quantity = 1 where id = $1', [item.id]),
    );
    expect(msg).toMatch(/confirmado/);

    await org.adminSession.rpc('ship_sales_order', {
      p_sales_order_id: so.id,
      p_idempotency_key: key('ship'),
      p_items: [{ item_id: item.id, quantity: 5 }],
    });
    b = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect([b.on_hand, b.reserved, b.available]).toEqual([15, 3, 12]);
    expect((await org.adminSession.one<{ status: string }>('select status from public.sales_orders where id = $1', [so.id])).status).toBe(
      'partially_shipped',
    );

    await org.adminSession.rpc('ship_sales_order', { p_sales_order_id: so.id, p_idempotency_key: key('ship') });
    b = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect([b.on_hand, b.reserved]).toEqual([12, 0]);

    const ret = await org.adminSession.rpc<{ id: string; exchange_order_id: string }>('create_sales_return', {
      p_sales_order_id: so.id,
      p_items: [{ item_id: item.id, quantity: 2, restock: true }],
      p_reason: 'Producto con falla',
      p_idempotency_key: key('ret'),
      p_is_exchange: true,
    });
    b = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect(b.on_hand).toBe(14);
    expect(ret.exchange_order_id).toBeTruthy();

    const msg2 = await errorOf(
      org.adminSession.rpc('create_sales_return', {
        p_sales_order_id: so.id,
        p_items: [{ item_id: item.id, quantity: 7 }],
        p_reason: 'Otra',
        p_idempotency_key: key('ret'),
      }),
    );
    expect(msg2).toMatch(/más de lo entregado/);
    await assertTraceability();
  });

  it('no permite reservar más que el disponible (dos pedidos sobre el mismo stock)', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'VTA-2');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 10);
    const customer = await org.adminSession.one<{ id: string }>(
      `insert into public.customers (organization_id, name) values ($1, 'Cliente Doble') returning id`,
      [org.orgId],
    );
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const so = await org.adminSession.one<{ id: string }>(
        'insert into public.sales_orders (organization_id, customer_id, warehouse_id) values ($1, $2, $3) returning id',
        [org.orgId, customer.id, org.warehouseId],
      );
      await org.adminSession.query(
        'insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity) values ($1, $2, $3, 7)',
        [org.orgId, so.id, p.variantId],
      );
      ids.push(so.id);
    }
    await org.adminSession.rpc('confirm_sales_order', { p_sales_order_id: ids[0] });
    const msg = await errorOf(org.adminSession.rpc('confirm_sales_order', { p_sales_order_id: ids[1] }));
    expect(msg).toMatch(/disponible insuficiente/);
    const b = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect([b.on_hand, b.reserved]).toEqual([10, 7]);

    await org.adminSession.rpc('cancel_sales_order', { p_sales_order_id: ids[0] });
    expect((await balance(org.adminSession, p.variantId, org.warehouseId)).reserved).toBe(0);
  });
});

describe('compras', () => {
  it('recepción parcial y total actualizan stock, costo y estado', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'CMP-1', { cost: 80 });
    const supplier = await org.adminSession.one<{ id: string }>(
      `insert into public.suppliers (organization_id, name) values ($1, 'Proveedor Uno') returning id`,
      [org.orgId],
    );
    const po = await org.adminSession.one<{ id: string; number: string }>(
      'insert into public.purchase_orders (organization_id, supplier_id, warehouse_id) values ($1, $2, $3) returning id, number',
      [org.orgId, supplier.id, org.warehouseId],
    );
    expect(po.number).toMatch(/^OC-\d{6}$/);
    const item = await org.adminSession.one<{ id: string }>(
      'insert into public.purchase_order_items (organization_id, purchase_order_id, variant_id, quantity, unit_cost) values ($1, $2, $3, 50, 90) returning id',
      [org.orgId, po.id, p.variantId],
    );

    const msg = await errorOf(
      org.adminSession.rpc('receive_purchase_order', {
        p_purchase_order_id: po.id,
        p_items: [{ item_id: item.id, quantity: 10 }],
        p_idempotency_key: key('rcv'),
      }),
    );
    expect(msg).toMatch(/emitidas/);

    await org.adminSession.rpc('set_purchase_order_status', { p_purchase_order_id: po.id, p_status: 'ordered' });
    await org.adminSession.rpc('receive_purchase_order', {
      p_purchase_order_id: po.id,
      p_items: [{ item_id: item.id, quantity: 20, lot_code: 'L2612', expires_at: '2027-06-30' }],
      p_idempotency_key: key('rcv'),
    });
    let status = await org.adminSession.one<{ status: string }>('select status from public.purchase_orders where id = $1', [po.id]);
    expect(status.status).toBe('partially_received');

    const over = await errorOf(
      org.adminSession.rpc('receive_purchase_order', {
        p_purchase_order_id: po.id,
        p_items: [{ item_id: item.id, quantity: 31 }],
        p_idempotency_key: key('rcv'),
      }),
    );
    expect(over).toMatch(/pendiente/);

    await org.adminSession.rpc('receive_purchase_order', {
      p_purchase_order_id: po.id,
      p_items: [{ item_id: item.id, quantity: 30 }],
      p_idempotency_key: key('rcv'),
    });
    status = await org.adminSession.one<{ status: string }>('select status from public.purchase_orders where id = $1', [po.id]);
    expect(status.status).toBe('received');
    expect((await balance(org.adminSession, p.variantId, org.warehouseId)).on_hand).toBe(50);
    const prod = await org.adminSession.one<{ cost_price: string }>('select cost_price from public.products where id = $1', [p.productId]);
    expect(Number(prod.cost_price)).toBe(90);
    const lots = await org.adminSession.query('select * from public.v_lot_stock where variant_id = $1', [p.variantId]);
    expect(lots).toHaveLength(1);
    await assertTraceability();
  });
});

describe('transferencias y conteos', () => {
  it('transferencia: compromete, despacha en tránsito y recibe en destino', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'TRF-1');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 30);
    const dest = await org.adminSession.one<{ id: string }>(
      `insert into public.warehouses (organization_id, branch_id, name, code) values ($1, $2, 'Depósito 2', 'D2') returning id`,
      [org.orgId, org.branchId],
    );
    const tr = await org.adminSession.rpc<{ id: string; number: string }>('create_stock_transfer', {
      p_organization_id: org.orgId,
      p_from_warehouse_id: org.warehouseId,
      p_to_warehouse_id: dest.id,
      p_items: [{ variant_id: p.variantId, quantity: 12 }],
      p_idempotency_key: key('tr'),
    });
    expect(tr.number).toMatch(/^TR-/);
    let origin = await balance(org.adminSession, p.variantId, org.warehouseId);
    expect([origin.on_hand, origin.committed, origin.available]).toEqual([30, 12, 18]);

    await org.adminSession.rpc('dispatch_stock_transfer', { p_transfer_id: tr.id });
    origin = await balance(org.adminSession, p.variantId, org.warehouseId);
    let target = await balance(org.adminSession, p.variantId, dest.id);
    expect([origin.on_hand, origin.committed]).toEqual([18, 0]);
    expect([target.on_hand, target.in_transit]).toEqual([0, 12]);

    const items = await org.adminSession.query<{ id: string }>('select id from public.stock_transfer_items where transfer_id = $1', [tr.id]);
    await org.adminSession.rpc('receive_stock_transfer', {
      p_transfer_id: tr.id,
      p_items: [{ item_id: items[0].id, quantity_received: 11 }],
    });
    target = await balance(org.adminSession, p.variantId, dest.id);
    expect([target.on_hand, target.in_transit]).toEqual([11, 0]);
    const notif = await org.adminSession.query(`select 1 from public.notifications where title like 'Transferencia recibida con faltantes%'`);
    expect(notif).toHaveLength(1);
    await assertTraceability();
  });

  it('inventario físico: registra la diferencia como movimiento', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'CNT-1');
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 25);
    const count = await org.adminSession.rpc<{ id: string }>('create_stock_count', {
      p_organization_id: org.orgId,
      p_warehouse_id: org.warehouseId,
    });
    const item = await org.adminSession.one<{ id: string; expected_qty: string }>(
      'select id, expected_qty from public.stock_count_items where count_id = $1 and variant_id = $2',
      [count.id, p.variantId],
    );
    expect(Number(item.expected_qty)).toBe(25);
    await org.adminSession.query('update public.stock_count_items set counted_qty = 22 where id = $1', [item.id]);
    const msg = await errorOf(
      org.adminSession.query('update public.stock_count_items set expected_qty = 22 where id = $1', [item.id]),
    );
    expect(msg).toMatch(/permission denied/);
    await org.adminSession.rpc('post_stock_count', { p_count_id: count.id });
    expect((await balance(org.adminSession, p.variantId, org.warehouseId)).on_hand).toBe(22);
    const mov = await org.adminSession.one<{ movement_type: string; quantity: string }>(
      `select movement_type, quantity from public.inventory_movements where reference_id = $1`,
      [count.id],
    );
    expect([mov.movement_type, Number(mov.quantity)]).toEqual(['count_adjustment', -3]);
    await assertTraceability();
  });
});

describe('alertas', () => {
  it('genera y resuelve la alerta de stock mínimo sin duplicarla', async () => {
    const p = await createProduct(org.adminSession, org.orgId, 'ALR-1', { minStock: 10 });
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 12);
    for (let i = 0; i < 2; i++) {
      await org.adminSession.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: p.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'manual_out',
        p_quantity: 2,
        p_idempotency_key: key(),
        p_reason: 'Venta mostrador',
      });
    }
    let alerts = await org.adminSession.query<{ kind: string }>(
      `select kind from public.notifications where dedupe_key = $1 and resolved_at is null`,
      [`low_stock:${p.variantId}`],
    );
    expect(alerts).toHaveLength(1);
    await stockIn(org.adminSession, org.orgId, p.variantId, org.warehouseId, 20);
    alerts = await org.adminSession.query(`select kind from public.notifications where dedupe_key = $1 and resolved_at is null`, [
      `low_stock:${p.variantId}`,
    ]);
    expect(alerts).toHaveLength(0);
  });

  it('los cambios relevantes quedan en la auditoría con datos personales redactados', async () => {
    const c = await org.adminSession.one<{ id: string }>(
      `insert into public.customers (organization_id, name, email) values ($1, 'Auditado', 'privado@cliente.test') returning id`,
      [org.orgId],
    );
    const log = await org.adminSession.one<{ changes: Record<string, unknown>; actor_id: string }>(
      `select changes, actor_id from public.audit_logs where entity_type = 'customers' and entity_id = $1`,
      [c.id],
    );
    expect(log.changes.email).toBe('[redactado]');
    expect(log.actor_id).toBe(org.admin.id);
    const msg = await errorOf(t.admin.query('delete from public.audit_logs'));
    expect(msg).toMatch(/inmutables/);
  });
});
