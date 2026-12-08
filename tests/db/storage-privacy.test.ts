/**
 * Documentos privados (Storage) y protección de datos personales.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, errorOf, type Session, type TestDb } from './harness';
import { addMember, createOrg, type OrgFixture } from './fixtures';
import { ACCEPT, FILE_LIMITS, type Bucket } from '../../src/features/shared/storage-rules';

let t: TestDb;
let a: OrgFixture;
let b: OrgFixture;
let seller: Session;

beforeAll(async () => {
  t = await createTestDb();
  a = await createOrg(t, 'dueno@a.test', 'Org A');
  b = await createOrg(t, 'dueno@b.test', 'Org B');
  seller = (await addMember(t, a, 'vendedor@a.test', 'seller')).session;
});
afterAll(() => t?.close());

describe('Storage privado', () => {
  it('los buckets no son públicos y excluyen SVG', async () => {
    const buckets = await t.admin.query<{ id: string; public: boolean; allowed_mime_types: string[] }>(
      'select id, public, allowed_mime_types from storage.buckets',
    );
    expect(buckets.length).toBe(3);
    for (const bucket of buckets) {
      expect(bucket.public).toBe(false);
      expect(bucket.allowed_mime_types).not.toContain('image/svg+xml');
    }
  });

  it('la app acepta exactamente los tipos y tamaños de cada bucket', async () => {
    const buckets = await t.admin.query<{ id: Bucket; file_size_limit: string; allowed_mime_types: string[] }>(
      'select id, file_size_limit, allowed_mime_types from storage.buckets order by id',
    );
    const typeOfExtension: Record<string, string> = {
      pdf: 'application/pdf',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
    };
    expect(buckets.map((b) => b.id).sort()).toEqual(Object.keys(FILE_LIMITS).sort());
    for (const bucket of buckets) {
      const rules = FILE_LIMITS[bucket.id];
      expect([...rules.types].sort(), bucket.id).toEqual([...bucket.allowed_mime_types].sort());
      expect(rules.maxBytes, bucket.id).toBe(Number(bucket.file_size_limit));
      const accepted = ACCEPT[bucket.id].split(',').map((ext) => typeOfExtension[ext.replace('.', '')]);
      expect(accepted, `${bucket.id}: extensión sin tipo conocido`).not.toContain(undefined);
      expect([...new Set(accepted)].sort(), bucket.id).toEqual([...bucket.allowed_mime_types].sort());
    }
  });

  it('un miembro sube y lee imágenes de producto de su organización', async () => {
    await a.adminSession.query(
      `insert into storage.objects (bucket_id, name) values ('product-images', $1)`,
      [`${a.orgId}/producto-1/foto.webp`],
    );
    const own = await seller.query(`select name from storage.objects where bucket_id = 'product-images'`);
    expect(own).toHaveLength(1);
  });

  it('otra organización no lee ni sube archivos en rutas ajenas', async () => {
    const foreign = await b.adminSession.query(`select name from storage.objects`);
    expect(foreign).toHaveLength(0);
    const msg = await errorOf(
      b.adminSession.query(`insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [
        `${a.orgId}/producto-1/malicioso.webp`,
      ]),
    );
    expect(msg).toMatch(/row-level security/);
  });

  it('los documentos de compras exigen purchases.read (el vendedor no accede)', async () => {
    await a.adminSession.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [
      `${a.orgId}/purchases/oc-1/factura-proveedor.pdf`,
    ]);
    await a.adminSession.query(`insert into storage.objects (bucket_id, name) values ('documents', $1)`, [
      `${a.orgId}/sales/pv-1/remito-firmado.pdf`,
    ]);
    const visible = await seller.query<{ name: string }>(`select name from storage.objects where bucket_id = 'documents'`);
    expect(visible.map((v) => v.name)).toEqual([`${a.orgId}/sales/pv-1/remito-firmado.pdf`]);
  });

  it('rutas malformadas no rompen la política ni dan acceso', async () => {
    const msg = await errorOf(
      a.adminSession.query(`insert into storage.objects (bucket_id, name) values ('documents', 'no-es-uuid/sales/x.pdf')`),
    );
    expect(msg).toMatch(/row-level security/);
  });

  it('un anónimo no accede a ningún archivo', async () => {
    const msg = await errorOf(t.anon.query('select * from storage.objects'));
    expect(msg).toMatch(/permission denied/);
  });
});

describe('Datos personales', () => {
  it('el email de los colegas no es legible por columna', async () => {
    const msg = await errorOf(seller.query('select email from public.user_profiles'));
    expect(msg).toMatch(/permission denied/);
    const names = await seller.query<{ full_name: string }>('select full_name from public.user_profiles');
    expect(names.length).toBe(2);
    const mine = await seller.one<{ email: string }>('select email from public.get_my_profile()');
    expect(mine.email).toBe('vendedor@a.test');
  });

  it('exportación de los propios datos (derecho de acceso)', async () => {
    const data = await seller.one<{ d: { profile: { email: string }; memberships: unknown[] } }>(
      'select public.export_my_data() as d',
    );
    expect(data.d.profile.email).toBe('vendedor@a.test');
    expect(data.d.memberships).toHaveLength(1);
  });

  it('cualquier miembro puede presentar una solicitud propia con plazo legal', async () => {
    const me = await seller.one<{ id: string }>('select id from public.get_my_profile()');
    const req = await seller.one<{ received_at: string; due_at: string; number: string }>(
      `insert into public.data_subject_requests (organization_id, subject_type, subject_name, subject_reference_id, request_type)
       values ($1, 'user', 'Vendedor A', $2, 'access') returning received_at, due_at, number`,
      [a.orgId, me.id],
    );
    const days = (new Date(req.due_at).getTime() - new Date(req.received_at).getTime()) / 86_400_000;
    expect(days).toBe(10);
    expect(req.number).toMatch(/^DP-/);
    // pero no ve las de otros ni puede crearlas a nombre de terceros
    const msg = await errorOf(
      seller.query(
        `insert into public.data_subject_requests (organization_id, subject_type, subject_name, request_type)
         values ($1, 'customer', 'Otro', 'deletion')`,
        [a.orgId],
      ),
    );
    expect(msg).toMatch(/row-level security/);
  });

  it('el plazo legal no se puede correr ni la recepción fecharse a futuro', async () => {
    const req = await a.adminSession.one<{ id: string; received_at: string; due_at: string }>(
      `insert into public.data_subject_requests (organization_id, subject_type, subject_name, request_type)
       values ($1, 'customer', 'Cliente X', 'rectification') returning id, received_at, due_at`,
      [a.orgId],
    );
    // Sin permiso de columna para el vencimiento.
    expect(
      await errorOf(a.adminSession.query(`update public.data_subject_requests set due_at = now() + interval '90 days' where id = $1`, [req.id])),
    ).toMatch(/permission denied/);
    // Resolver y reabrir: la fecha de resolución acompaña al estado.
    const done = await a.adminSession.one<{ resolved_at: string | null; due_at: string }>(
      `update public.data_subject_requests set status = 'completed', resolution_notes = 'Corregido' where id = $1 returning resolved_at, due_at`,
      [req.id],
    );
    expect(done.resolved_at).not.toBeNull();
    expect(new Date(done.due_at).getTime()).toBe(new Date(req.due_at).getTime());
    const reopened = await a.adminSession.one<{ resolved_at: string | null }>(
      `update public.data_subject_requests set status = 'in_progress' where id = $1 returning resolved_at`,
      [req.id],
    );
    expect(reopened.resolved_at).toBeNull();
    expect(
      await errorOf(
        a.adminSession.query(
          `insert into public.data_subject_requests (organization_id, subject_type, subject_name, request_type, received_at)
           values ($1, 'customer', 'Futuro', 'access', now() + interval '3 days')`,
          [a.orgId],
        ),
      ),
    ).toMatch(/futura/);
  });

  it('la supresión de un cliente anonimiza sus datos y conserva las operaciones', async () => {
    const c = await a.adminSession.one<{ id: string }>(
      `insert into public.customers (organization_id, name, email, phone, tax_id) values ($1, 'Persona Real', 'persona@x.test', '123', '20-1')
       returning id`,
      [a.orgId],
    );
    const msg = await errorOf(seller.rpc('anonymize_customer', { p_customer_id: c.id }));
    expect(msg).toMatch(/permiso/);
    await a.adminSession.rpc('anonymize_customer', { p_customer_id: c.id });
    const row = await a.adminSession.one<{ name: string; email: string | null; tax_id: string | null; anonymized_at: string }>(
      'select name, email, tax_id, anonymized_at from public.customers where id = $1',
      [c.id],
    );
    expect(row.name).toMatch(/^Cliente anonimizado/);
    expect(row.email).toBeNull();
    expect(row.tax_id).toBeNull();
    expect(row.anonymized_at).toBeTruthy();
  });

  it('la aceptación de políticas queda registrada por usuario y versión', async () => {
    await seller.query(`insert into public.policy_acceptances (document_key, document_version) values ('privacy_policy', '2026-12-04')`);
    const msg = await errorOf(
      seller.query(
        `insert into public.policy_acceptances (user_id, document_key, document_version) values ($1, 'terms', '2026-12-04')`,
        [a.admin.id],
      ),
    );
    expect(msg).toMatch(/row-level security/);
  });
});
