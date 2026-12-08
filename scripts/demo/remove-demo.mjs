#!/usr/bin/env node
/**
 * Borra TODAS las organizaciones de demostración (is_demo = true), sus
 * archivos en Storage y los usuarios demo que ya no pertenezcan a ninguna
 * organización real.
 *
 *   node --env-file=.env.demo scripts/demo/remove-demo.mjs            (muestra qué borraría)
 *   node --env-file=.env.demo scripts/demo/remove-demo.mjs --confirm  (borra)
 *   ... --org <uuid>   para borrar solo una organización demo
 *
 * Nunca borra una organización real: la función purge_demo_organization lo
 * rechaza en la base aunque se le pase otro id.
 */
import { existsSync, unlinkSync } from 'node:fs';
import { argValue, CREDENTIALS_FILE, fail, readConfig, requireConfirm, serviceClient } from './common.mjs';

const BUCKETS = ['product-images', 'org-assets', 'documents'];

const PAGE = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function removeFolder(admin, bucket, prefix, depth = 5) {
  // Primero se lista todo (paginado) y después se borra, para no saltear
  // entradas al correr el offset mientras se eliminan archivos.
  const entries = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: PAGE, offset });
    if (error || !data) break;
    entries.push(...data);
    if (data.length < PAGE) break;
  }
  let removed = 0;
  const files = entries.filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
  for (let i = 0; i < files.length; i += PAGE) {
    const batch = files.slice(i, i + PAGE);
    const r = await admin.storage.from(bucket).remove(batch);
    if (r.error) throw new Error(`Storage ${bucket}: ${r.error.message}`);
    removed += batch.length;
  }
  if (depth > 0) {
    for (const folder of entries.filter((o) => !o.id)) removed += await removeFolder(admin, bucket, `${prefix}/${folder.name}`, depth - 1);
  }
  return removed;
}

async function demoUsers(admin) {
  const users = [];
  for (let page = 1; page < 100; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`No se pudieron listar usuarios: ${error.message}`);
    users.push(...data.users.filter((u) => u.app_metadata?.demo === true));
    if (data.users.length < 1000) break;
  }
  return users;
}

async function main() {
  const config = readConfig();
  const admin = serviceClient(config);
  const only = argValue('--org');
  // Sin esto, "--confirm --org" (sin id) borraría todas las demos en vez de una.
  if (process.argv.includes('--org') && !UUID.test(only ?? '')) fail('--org necesita el id (UUID) de una organización de demostración.');

  let query = admin.from('organizations').select('id, name').eq('is_demo', true);
  if (only) query = query.eq('id', only);
  const { data: orgs, error } = await query;
  if (error) fail(`No se pudieron leer las organizaciones: ${error.message}`);
  const users = await demoUsers(admin);

  requireConfirm(
    `Proyecto: ${new URL(config.url).host}\n` +
      `Organizaciones de demostración a borrar (${orgs.length}): ${orgs.map((o) => o.name).join(', ') || 'ninguna'}\n` +
      `Usuarios demo candidatos (${users.length}); se borran solo los que no queden en una organización real.\n` +
      'Esta acción no se puede deshacer.',
  );

  for (const org of orgs) {
    let files = 0;
    for (const bucket of BUCKETS) files += await removeFolder(admin, bucket, org.id);
    const r = await admin.rpc('purge_demo_organization', { p_organization_id: org.id });
    if (r.error) fail(`No se pudo borrar ${org.name}: ${r.error.message}`);
    console.log(`✔ ${org.name}: organización, datos y ${files} archivo(s) borrados.`);
  }

  let deleted = 0;
  for (const u of users) {
    const m = await admin.from('organization_members').select('id', { count: 'exact', head: true }).eq('user_id', u.id);
    if (m.error) fail(`No se pudo verificar la membresía de un usuario demo: ${m.error.message}`);
    if ((m.count ?? 0) > 0) {
      console.log(`• Se conserva un usuario demo que pertenece a otra organización (id ${u.id}).`);
      continue;
    }
    const d = await admin.auth.admin.deleteUser(u.id);
    if (d.error) fail(`No se pudo borrar un usuario demo: ${d.error.message}`);
    deleted += 1;
  }
  console.log(`✔ ${deleted} usuario(s) demo borrados.`);

  if (!only && existsSync(CREDENTIALS_FILE)) {
    unlinkSync(CREDENTIALS_FILE);
    console.log(`✔ ${CREDENTIALS_FILE} eliminado.`);
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
