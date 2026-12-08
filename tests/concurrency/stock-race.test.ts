/**
 * Concurrencia REAL contra un PostgreSQL con varias conexiones
 * (Supabase local o un proyecto de staging con las migraciones aplicadas).
 *
 *   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm run test:concurrency
 *
 * PGlite es de una sola conexión, así que esta prueba se omite si no hay
 * DATABASE_URL. Usa una organización de prueba propia y la borra al final.
 * NUNCA la ejecutes contra producción.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
const run = url ? describe : describe.skip;

run('stock bajo concurrencia', () => {
  let sql: postgres.Sql;
  let userId: string;
  let orgId: string;
  let variantId: string;
  let warehouseId: string;

  async function asUser<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    return sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: 'authenticated' })}, true)`;
      await tx`set local role authenticated`;
      return fn(tx);
    }) as Promise<T>;
  }

  beforeAll(async () => {
    // Con el pooler de Supabase en modo sesión, cada conexión ocupa un lugar del pool:
    // DB_POOL_MAX lo limita (las 20 operaciones igual compiten entre sí).
    sql = postgres(url!, { max: Number(process.env.DB_POOL_MAX ?? 20), onnotice: () => {} });
    const email = `concurrency-${Date.now()}@example.com`;
    [{ id: userId }] = await sql`insert into auth.users (id, email, aud, role) values (gen_random_uuid(), ${email}, 'authenticated', 'authenticated') returning id`;
    const org = await asUser((tx) => tx`select (public.create_organization('Prueba de concurrencia', p_is_demo => true)).id as id`);
    orgId = org[0].id;
    const [p] = await asUser(
      (tx) => tx`insert into public.products (organization_id, sku, name) values (${orgId}, 'RACE-1', 'Producto concurrente') returning id`,
    );
    [{ id: variantId }] = await sql`select id from public.product_variants where product_id = ${p.id} and is_default`;
    [{ id: warehouseId }] = await sql`select id from public.warehouses where organization_id = ${orgId} limit 1`;
    await asUser(
      (tx) =>
        tx`select public.register_stock_movement(${orgId}, ${variantId}, ${warehouseId}, 'initial', 10, ${'race-init-' + orgId})`,
    );
  });

  afterAll(async () => {
    if (orgId) await asUser((tx) => tx`select public.delete_demo_organization(${orgId})`);
    if (userId) await sql`delete from auth.users where id = ${userId}`;
    await sql?.end();
  });

  it('20 salidas simultáneas de 1 unidad sobre 10 en stock: 10 éxitos, 10 rechazos, saldo 0', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        asUser(
          (tx) =>
            tx`select public.register_stock_movement(${orgId}, ${variantId}, ${warehouseId}, 'manual_out', 1, ${`race-${orgId}-${i}`}, p_reason => 'carrera')`,
        ),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    // Los rechazos tienen que ser por stock, no por conexión u otro error.
    const reasons = results.flatMap((r) => (r.status === 'rejected' ? [String((r.reason as Error).message)] : []));
    expect(reasons.filter((m) => !m.startsWith('Stock insuficiente'))).toEqual([]);
    expect(ok).toBe(10);
    const [{ on_hand }] = await sql`select on_hand from public.inventory_balances where variant_id = ${variantId}`;
    expect(Number(on_hand)).toBe(0);
    const [{ total }] = await sql`select sum(quantity) as total from public.inventory_movements where variant_id = ${variantId}`;
    expect(Number(total)).toBe(0);
  });

  it('la misma clave enviada 10 veces en paralelo genera un único movimiento', async () => {
    await asUser(
      (tx) => tx`select public.register_stock_movement(${orgId}, ${variantId}, ${warehouseId}, 'manual_in', 5, ${'refill-' + orgId})`,
    );
    const k = `same-${orgId}`;
    await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        asUser((tx) => tx`select public.register_stock_movement(${orgId}, ${variantId}, ${warehouseId}, 'manual_in', 3, ${k})`),
      ),
    );
    const [{ n }] = await sql`select count(*) as n from public.inventory_movements where idempotency_key = ${k}`;
    expect(Number(n)).toBe(1);
    const [{ on_hand }] = await sql`select on_hand from public.inventory_balances where variant_id = ${variantId}`;
    expect(Number(on_hand)).toBe(8);
  });
});
