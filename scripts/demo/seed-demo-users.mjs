#!/usr/bin/env node
/**
 * Crea una organización de DEMOSTRACIÓN con un usuario por rol.
 *
 *   node --env-file=.env.demo scripts/demo/seed-demo-users.mjs --confirm
 *
 * Variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
 * DEMO_EMAIL_DOMAIN (opcional, por defecto example.com).
 *
 * - Los usuarios se marcan con app_metadata.demo = true (solo el servidor puede escribirlo).
 * - La organización la crea create_demo_organization(): queda con is_demo = true
 *   y todos sus datos son ficticios.
 * - Las contraseñas se generan al azar y se guardan en .demo-credentials.json
 *   (ignorado por git, permisos 600). No se imprimen en pantalla.
 * - Para borrar todo: scripts/demo/remove-demo.mjs --confirm
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { anonClient, CREDENTIALS_FILE, fail, readConfig, requireConfirm, serviceClient } from './common.mjs';

const DOMAIN = (process.env.DEMO_EMAIL_DOMAIN ?? 'example.com').trim();
const USERS = [
  { key: 'admin', role: 'admin', name: 'Demo Administración' },
  { key: 'gerencia', role: 'manager', name: 'Demo Gerencia' },
  { key: 'deposito', role: 'warehouse', name: 'Demo Depósito' },
  { key: 'compras', role: 'buyer', name: 'Demo Compras' },
  { key: 'ventas', role: 'seller', name: 'Demo Ventas' },
  { key: 'operador', role: 'operator', name: 'Demo Operación' },
  { key: 'consulta', role: 'viewer', name: 'Demo Consulta' },
];

const password = () => `${randomBytes(15).toString('base64url')}a7`;

async function main() {
  const config = readConfig({ needAnon: true });
  requireConfirm(
    `Se van a crear ${USERS.length} usuarios demo (@${DOMAIN}) y una organización de demostración en ${new URL(config.url).host}.\n` +
      'No modifica organizaciones reales. Usalo en desarrollo o staging.',
  );
  const admin = serviceClient(config);
  const credentials = [];

  // 1) Usuarios (confirmados, sin enviar emails).
  for (const u of USERS) {
    const email = `demo.${u.key}@${DOMAIN}`;
    const pass = password();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pass,
      email_confirm: true,
      user_metadata: { full_name: u.name },
      app_metadata: { demo: true },
    });
    if (error) {
      fail(`No se pudo crear ${email}: ${error.message}. Si ya existe, ejecutá antes scripts/demo/remove-demo.mjs --confirm.`);
    }
    credentials.push({ ...u, email, password: pass, id: data.user.id });
  }

  // 2) La administradora crea la organización demo con su sesión (como en la app).
  const owner = credentials[0];
  const ownerClient = anonClient(config);
  const signIn = await ownerClient.auth.signInWithPassword({ email: owner.email, password: owner.password });
  if (signIn.error) fail(`No se pudo iniciar sesión como ${owner.email}: ${signIn.error.message}`);
  const created = await ownerClient.rpc('create_demo_organization');
  if (created.error) fail(`create_demo_organization falló: ${created.error.message}`);
  const orgId = created.data.id;

  const roles = await ownerClient.from('roles').select('id, key').eq('organization_id', orgId);
  if (roles.error) fail(`No se pudieron leer los roles: ${roles.error.message}`);
  const roleId = new Map(roles.data.map((r) => [r.key, r.id]));

  // 3) El resto entra por invitación, igual que un usuario real.
  for (const u of credentials.slice(1)) {
    const inv = await ownerClient.rpc('create_invitation', { p_organization_id: orgId, p_email: u.email, p_role_id: roleId.get(u.role) });
    if (inv.error) fail(`create_invitation (${u.email}) falló: ${inv.error.message}`);
    const client = anonClient(config);
    const s = await client.auth.signInWithPassword({ email: u.email, password: u.password });
    if (s.error) fail(`No se pudo iniciar sesión como ${u.email}: ${s.error.message}`);
    const accepted = await client.rpc('accept_invitation', { p_token: inv.data[0].token });
    if (accepted.error) fail(`accept_invitation (${u.email}) falló: ${accepted.error.message}`);
    await client.auth.signOut();
  }
  await ownerClient.auth.signOut();

  writeFileSync(
    CREDENTIALS_FILE,
    JSON.stringify({ organization_id: orgId, created_at: new Date().toISOString(), users: credentials.map(({ id: _id, ...c }) => c) }, null, 2),
    { mode: 0o600 },
  );
  console.log(`\n✔ Organización de demostración creada (${orgId}).`);
  console.log(`✔ ${credentials.length} usuarios demo: ${credentials.map((c) => c.email).join(', ')}`);
  console.log(`  Las contraseñas están en ${CREDENTIALS_FILE} (no se suben al repositorio). Borrá el archivo cuando no lo necesites.\n`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
