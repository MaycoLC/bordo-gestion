/**
 * Configuración pública del frontend. Solo variables VITE_* (se incluyen en
 * el bundle, por eso NUNCA deben contener secretos).
 */
export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  appName: string;
  ownerName: string;
  /** Envío de invitaciones por email con la Edge Function send-invitation (opcional). */
  inviteEmails: boolean;
  configured: boolean;
  problem: string | null;
}

function decodeJwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(json) as { role?: string };
    return payload.role ?? null;
  } catch {
    return null;
  }
}

export function readEnv(source: Record<string, string | undefined> = import.meta.env): PublicEnv {
  const supabaseUrl = (source.VITE_SUPABASE_URL ?? '').trim();
  const supabaseAnonKey = (source.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const appName = (source.VITE_APP_NAME ?? 'Bordó').trim() || 'Bordó';
  const ownerName = (source.VITE_OWNER_NAME ?? '').trim();
  const inviteEmails = (source.VITE_INVITE_EMAILS ?? '').trim() === 'true';

  let problem: string | null = null;
  if (!supabaseUrl || !supabaseAnonKey) {
    problem = 'Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY. Copiá .env.example a .env y completalas.';
  } else if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(supabaseUrl)) {
    problem = 'VITE_SUPABASE_URL debe usar HTTPS.';
  } else if (supabaseAnonKey.startsWith('sb_secret_') || decodeJwtRole(supabaseAnonKey) === 'service_role') {
    // Defensa en profundidad: la clave de servicio jamás debe llegar al navegador.
    problem = 'La clave configurada es de servicio (service_role / secret). Usá la clave pública (anon o publishable).';
  }

  return { supabaseUrl, supabaseAnonKey, appName, ownerName, inviteEmails, configured: problem === null, problem };
}

export const env = readEnv();
