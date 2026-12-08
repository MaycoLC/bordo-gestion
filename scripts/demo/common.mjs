/**
 * Utilidades compartidas por los scripts de demostración.
 * Se ejecutan SOLO en una terminal local o en CI, nunca en el navegador:
 * usan la clave service_role, que da acceso total al proyecto.
 */
import { createClient } from '@supabase/supabase-js';

export const CREDENTIALS_FILE = '.demo-credentials.json';

export function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function jwtRole(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
}

/** Lee y valida la configuración del entorno. */
export function readConfig({ needAnon = false } = {}) {
  const url = (process.env.SUPABASE_URL ?? '').trim();
  const service = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  const anon = (process.env.SUPABASE_ANON_KEY ?? '').trim();
  if (!url || !service) {
    fail('Definí SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (por ejemplo: node --env-file=.env.demo scripts/demo/...). Ver .env.example.');
  }
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) fail('SUPABASE_URL debe usar https (o ser local).');
  const isSecret = service.startsWith('sb_secret_') || jwtRole(service) === 'service_role';
  if (!isSecret) fail('SUPABASE_SERVICE_ROLE_KEY no parece una clave de servicio (service_role o sb_secret_...).');
  if (needAnon) {
    if (!anon) fail('Definí SUPABASE_ANON_KEY (la clave pública anon o publishable) para iniciar sesión como los usuarios demo.');
    if (anon.startsWith('sb_secret_') || jwtRole(anon) === 'service_role') fail('SUPABASE_ANON_KEY no puede ser la clave de servicio.');
  }
  return { url, service, anon };
}

export function serviceClient({ url, service }) {
  return createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function anonClient({ url, anon }) {
  return createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Pide confirmación explícita con --confirm. */
export function requireConfirm(description) {
  if (!process.argv.includes('--confirm')) {
    console.log(`\n${description}\n\nPara continuar, volvé a ejecutar con --confirm.\n`);
    process.exit(0);
  }
}

export function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
