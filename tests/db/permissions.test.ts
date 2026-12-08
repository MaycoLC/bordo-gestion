/**
 * RBAC: cada rol solo hace lo que su permiso habilita, y la verificación
 * ocurre en la base (RLS y RPC), no en la interfaz.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, key, type Session, type TestDb } from './harness';
import { addMember, balance, createOrg, createProduct, stockIn, type OrgFixture } from './fixtures';

let t: TestDb;
let org: OrgFixture;
let seller: Session;
let operator: Session;
let viewer: Session;
let product: { productId: string; variantId: string };

beforeAll(async () => {
  t = await createTestDb();
  org = await createOrg(t, 'admin@acme.test', 'ACME');
  seller = (await addMember(t, org, 'vende@acme.test', 'seller')).session;
  operator = (await addMember(t, org, 'opera@acme.test', 'operator')).session;
  viewer = (await addMember(t, org, 'mira@acme.test', 'viewer')).session;
  product = await createProduct(org.adminSession, org.orgId, 'P-001');
  await stockIn(org.adminSession, org.orgId, product.variantId, org.warehouseId, 100);
});
afterAll(() => t?.close());

describe('vendedor', () => {
  it('no puede cambiar la configuración de la organización', async () => {
    const rows = await seller.query(
      'update public.organization_settings set allow_negative_stock = true where organization_id = $1 returning 1',
      [org.orgId],
    );
    expect(rows).toHaveLength(0);
    const rows2 = await seller.query(`update public.organizations set name = 'Mía' where id = $1 returning 1`, [org.orgId]);
    expect(rows2).toHaveLength(0);
  });

  it('no puede darse permisos ni administrar usuarios', async () => {
    const role = await seller.one<{ id: string }>(
      `select id from public.roles where organization_id = $1 and key = 'seller'`,
      [org.orgId],
    );
    const msg = await errorOf(
      seller.query(
        `insert into public.role_permissions (organization_id, role_id, permission_key) values ($1, $2, 'settings.manage')`,
        [org.orgId, role.id],
      ),
    );
    expect(msg).toMatch(/permission denied/);
    const msg2 = await errorOf(seller.query('select * from public.get_organization_members($1)', [org.orgId]));
    expect(msg2).toMatch(/permiso/);
    const adminRole = await org.adminSession.one<{ id: string }>(
      `select id from public.roles where organization_id = $1 and key = 'admin'`,
      [org.orgId],
    );
    // El email no es legible por columna (privacidad): se usa la RPC con users.read.
    const member = await org.adminSession.one<{ member_id: string }>(
      `select member_id from public.get_organization_members($1) where email = 'vende@acme.test'`,
      [org.orgId],
    );
    const msg3 = await errorOf(
      seller.rpc('update_member', {
        p_member_id: member.member_id,
        p_role_id: adminRole.id,
        p_status: 'active',
        p_all_branches: true,
      }),
    );
    expect(msg3).toMatch(/permiso/);
    const msg4 = await errorOf(
      seller.query('insert into public.organization_members (organization_id, user_id, role_id) values ($1, $2, $3)', [
        org.orgId,
        org.admin.id,
        adminRole.id,
      ]),
    );
    expect(msg4).toMatch(/permission denied/);
  });

  it('no puede ajustar stock ni ver auditoría, pero sí presupuestar', async () => {
    const msg = await errorOf(
      seller.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: product.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'adjustment_in',
        p_quantity: 5,
        p_idempotency_key: key(),
        p_reason: 'quiero más',
      }),
    );
    expect(msg).toMatch(/permiso/);
    const audit = await seller.query('select 1 from public.audit_logs');
    expect(audit).toHaveLength(0);

    const customer = await seller.one<{ id: string }>(
      `insert into public.customers (organization_id, name) values ($1, 'Cliente del vendedor') returning id`,
      [org.orgId],
    );
    const order = await seller.one<{ id: string; number: string }>(
      `insert into public.sales_orders (organization_id, customer_id, warehouse_id) values ($1, $2, $3) returning id, number`,
      [org.orgId, customer.id, org.warehouseId],
    );
    expect(order.number).toMatch(/^PV-\d{6}$/);
  });

  it('no puede crear un pedido ya confirmado para saltear la reserva', async () => {
    const customer = await seller.one<{ id: string }>(
      `select id from public.customers where organization_id = $1 limit 1`,
      [org.orgId],
    );
    const msg = await errorOf(
      seller.query(
        `insert into public.sales_orders (organization_id, customer_id, warehouse_id, status) values ($1, $2, $3, 'shipped')`,
        [org.orgId, customer.id, org.warehouseId],
      ),
    );
    expect(msg).toMatch(/row-level security/);
  });
});

describe('operador', () => {
  it('no puede escribir saldos ni movimientos directamente', async () => {
    const msg = await errorOf(
      operator.query('update public.inventory_balances set on_hand = 9999 where variant_id = $1', [product.variantId]),
    );
    expect(msg).toMatch(/permission denied/);
    const msg2 = await errorOf(
      operator.query(
        `insert into public.inventory_movements (organization_id, variant_id, warehouse_id, movement_type, quantity, balance_after, idempotency_key)
         values ($1, $2, $3, 'manual_in', 10, 110, 'directo-123')`,
        [org.orgId, product.variantId, org.warehouseId],
      ),
    );
    expect(msg2).toMatch(/permission denied/);
    expect((await balance(org.adminSession, product.variantId, org.warehouseId)).on_hand).toBe(100);
  });

  it('registra entradas y salidas con movimiento trazable', async () => {
    const mov = await operator.rpc<{ quantity: string; balance_after: string; created_by: string }>(
      'register_stock_movement',
      {
        p_organization_id: org.orgId,
        p_variant_id: product.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'manual_out',
        p_quantity: 3,
        p_idempotency_key: key(),
        p_reason: 'Consumo interno',
      },
    );
    expect(Number(mov.quantity)).toBe(-3);
    expect(Number(mov.balance_after)).toBe(97);
    expect(mov.created_by).toBeTruthy();
  });

  it('no puede registrar ajustes ni pérdidas (requiere inventory.adjust)', async () => {
    const msg = await errorOf(
      operator.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: product.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'loss',
        p_quantity: 1,
        p_idempotency_key: key(),
        p_reason: 'rotura',
      }),
    );
    expect(msg).toMatch(/permiso/);
  });
});

describe('consulta', () => {
  it('solo lee', async () => {
    expect((await viewer.query('select 1 from public.products')).length).toBeGreaterThan(0);
    const msg = await errorOf(
      viewer.query(`insert into public.products (organization_id, sku, name) values ($1, 'V-1', 'x')`, [org.orgId]),
    );
    expect(msg).toMatch(/row-level security/);
    const updated = await viewer.query(`update public.products set name = 'x' where id = $1 returning 1`, [product.productId]);
    expect(updated).toHaveLength(0);
  });
});

describe('administración', () => {
  it('no se puede quitar permisos al rol Administrador ni dejar la organización sin admin', async () => {
    const adminRole = await org.adminSession.one<{ id: string }>(
      `select id from public.roles where organization_id = $1 and key = 'admin'`,
      [org.orgId],
    );
    const msg = await errorOf(
      org.adminSession.rpc('save_role', {
        p_organization_id: org.orgId,
        p_name: 'Administrador',
        p_description: null,
        p_permissions: ['dashboard.view'],
        p_role_id: adminRole.id,
      }),
    );
    expect(msg).toMatch(/Administrador/);
    // La tabla no se puede tocar directamente, ni siquiera siendo admin.
    expect(
      await errorOf(
        org.adminSession.query(`delete from public.role_permissions where role_id = $1 and permission_key = 'users.manage'`, [
          adminRole.id,
        ]),
      ),
    ).toMatch(/permission denied/);
    const me = await org.adminSession.one<{ id: string }>(
      'select id from public.organization_members where organization_id = $1 and user_id = $2',
      [org.orgId, org.admin.id],
    );
    const msg2 = await errorOf(
      org.adminSession.rpc('update_member', {
        p_member_id: me.id,
        p_role_id: adminRole.id,
        p_status: 'suspended',
        p_all_branches: true,
      }),
    );
    expect(msg2).toMatch(/propio|administrador/);
  });

  it('suspender a un usuario le quita el acceso inmediatamente', async () => {
    const { session, user } = await addMember(t, org, 'temporal@acme.test', 'viewer');
    expect((await session.query('select 1 from public.products')).length).toBeGreaterThan(0);
    const member = await org.adminSession.one<{ id: string; role_id: string }>(
      'select id, role_id from public.organization_members where organization_id = $1 and user_id = $2',
      [org.orgId, user.id],
    );
    await org.adminSession.rpc('update_member', {
      p_member_id: member.id,
      p_role_id: member.role_id,
      p_status: 'suspended',
      p_all_branches: true,
    });
    expect(await session.query('select 1 from public.products')).toHaveLength(0);
  });

  it('la invitación solo la acepta el email invitado y una sola vez', async () => {
    const role = await org.adminSession.one<{ id: string }>(
      `select id from public.roles where organization_id = $1 and key = 'buyer'`,
      [org.orgId],
    );
    const invite = await org.adminSession.one<{ token: string }>(
      'select token from public.create_invitation(p_organization_id => $1, p_email => $2, p_role_id => $3)',
      [org.orgId, 'compras@acme.test', role.id],
    );
    const intruder = await t.createUser('intruso@otro.test');
    const msg = await errorOf(t.as(intruder).rpc('accept_invitation', { p_token: invite.token }));
    expect(msg).toMatch(/otro email/);
    const buyer = await t.createUser('compras@acme.test');
    await t.as(buyer).rpc('accept_invitation', { p_token: invite.token });
    const msg2 = await errorOf(t.as(buyer).rpc('accept_invitation', { p_token: invite.token }));
    expect(msg2).toMatch(/no es válida/);
    // El token no se guarda en claro.
    const stored = await t.admin.query<{ token_hash: string }>('select token_hash from public.invitations');
    expect(stored.every((r) => r.token_hash !== invite.token && r.token_hash.length === 64)).toBe(true);
  });

  it('el acceso por sucursal limita los depósitos visibles y operables', async () => {
    const other = await org.adminSession.one<{ id: string }>(
      `insert into public.branches (organization_id, name, code) values ($1, 'Sucursal Oeste', 'OES') returning id`,
      [org.orgId],
    );
    const otherWh = await org.adminSession.one<{ id: string }>(
      `insert into public.warehouses (organization_id, branch_id, name, code) values ($1, $2, 'Depósito Oeste', 'DO') returning id`,
      [org.orgId, other.id],
    );
    await stockIn(org.adminSession, org.orgId, product.variantId, otherWh.id, 20);
    const { session } = await addMember(t, org, 'local@acme.test', 'warehouse', {
      allBranches: false,
      branchIds: [other.id],
    });
    const visible = await session.query<{ warehouse_id: string }>('select warehouse_id from public.inventory_balances');
    expect(visible.map((v) => v.warehouse_id)).toEqual([otherWh.id]);
    const msg = await errorOf(
      session.rpc('register_stock_movement', {
        p_organization_id: org.orgId,
        p_variant_id: product.variantId,
        p_warehouse_id: org.warehouseId,
        p_movement_type: 'manual_in',
        p_quantity: 1,
        p_idempotency_key: key(),
      }),
    );
    expect(msg).toMatch(/depósito/);
  });
});
