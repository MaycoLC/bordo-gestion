import type { Session, TestDb, TestUser } from './harness';
import { key } from './harness';

export interface OrgFixture {
  orgId: string;
  admin: TestUser;
  adminSession: Session;
  warehouseId: string;
  branchId: string;
}

export async function createOrg(t: TestDb, email: string, name: string): Promise<OrgFixture> {
  const admin = await t.createUser(email);
  const adminSession = t.as(admin);
  const org = await adminSession.rpc<{ id: string }>('create_organization', { p_name: name });
  const orgId = org.id;
  const wh = await adminSession.one<{ id: string; branch_id: string }>(
    'select id, branch_id from public.warehouses where organization_id = $1',
    [orgId],
  );
  return { orgId, admin, adminSession, warehouseId: wh.id, branchId: wh.branch_id };
}

/** Invita y acepta: agrega un usuario con el rol indicado. */
export async function addMember(
  t: TestDb,
  org: OrgFixture,
  email: string,
  roleKey: string,
  opts: { allBranches?: boolean; branchIds?: string[] } = {},
): Promise<{ user: TestUser; session: Session }> {
  const role = await org.adminSession.one<{ id: string }>(
    'select id from public.roles where organization_id = $1 and key = $2',
    [org.orgId, roleKey],
  );
  const invite = await org.adminSession.one<{ token: string }>(
    'select token from public.create_invitation(p_organization_id => $1, p_email => $2, p_role_id => $3, p_all_branches => $4, p_branch_ids => $5)',
    [org.orgId, email, role.id, opts.allBranches ?? true, opts.branchIds ?? []],
  );
  const user = await t.createUser(email);
  const session = t.as(user);
  await session.rpc('accept_invitation', { p_token: invite.token });
  return { user, session };
}

export async function createProduct(
  s: Session,
  orgId: string,
  sku: string,
  opts: { minStock?: number; cost?: number; price?: number } = {},
): Promise<{ productId: string; variantId: string }> {
  const product = await s.one<{ id: string }>(
    `insert into public.products (organization_id, sku, name, cost_price, sale_price, min_stock)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [orgId, sku, `Producto ${sku}`, opts.cost ?? 100, opts.price ?? 180, opts.minStock ?? 0],
  );
  const variant = await s.one<{ id: string }>(
    'select id from public.product_variants where product_id = $1 and is_default',
    [product.id],
  );
  return { productId: product.id, variantId: variant.id };
}

export async function stockIn(
  s: Session,
  orgId: string,
  variantId: string,
  warehouseId: string,
  quantity: number,
  unitCost = 100,
): Promise<void> {
  await s.rpc('register_stock_movement', {
    p_organization_id: orgId,
    p_variant_id: variantId,
    p_warehouse_id: warehouseId,
    p_movement_type: 'initial',
    p_quantity: quantity,
    p_idempotency_key: key('in'),
    p_unit_cost: unitCost,
  });
}

export async function balance(
  s: Session,
  variantId: string,
  warehouseId: string,
): Promise<{ on_hand: number; reserved: number; committed: number; in_transit: number; available: number }> {
  const rows = await s.query<Record<string, string>>(
    `select on_hand, reserved, committed, in_transit, available from public.inventory_balances
     where variant_id = $1 and warehouse_id = $2`,
    [variantId, warehouseId],
  );
  const r = rows[0] ?? { on_hand: '0', reserved: '0', committed: '0', in_transit: '0', available: '0' };
  return {
    on_hand: Number(r.on_hand),
    reserved: Number(r.reserved),
    committed: Number(r.committed),
    in_transit: Number(r.in_transit),
    available: Number(r.available),
  };
}
