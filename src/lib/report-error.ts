import { supabase } from './supabase';

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const LONG_NUMBER = /\d{6,}/g;
const TOKENISH = /[A-Za-z0-9_-]{32,}/g;
const QUERY = /\?[^\s)]*/g;

/** Quita datos personales o secretos que pudieran colarse en un mensaje de error. */
export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(EMAIL, '[email]')
    .replace(TOKENISH, '[token]')
    .replace(LONG_NUMBER, '[número]')
    .replace(QUERY, '')
    .slice(0, 300);
}

/**
 * Ruta sin query ni tokens (por ejemplo /invitacion/<token> o /restablecer).
 * Los UUID se conservan: identifican registros, no personas.
 */
export function sanitizePath(path: string): string {
  return path
    .replace(/[?#].*$/, '')
    .split('/')
    .map((segment) => (/^[A-Za-z0-9_-]{32,}$/.test(segment) && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(segment) ? ':token' : segment))
    .join('/')
    .slice(0, 200);
}

/**
 * Registra un error de la interfaz en la organización activa (si hay sesión).
 * Nunca lanza: reportar un error no debe provocar otro.
 */
export async function reportClientError(error: unknown, path = window.location.pathname): Promise<void> {
  try {
    const orgId = localStorage.getItem('bordo.org');
    if (!orgId) return;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    await supabase.rpc('report_client_error', {
      p_organization_id: orgId,
      p_message: sanitizeErrorMessage(message),
      p_path: sanitizePath(path),
    });
  } catch {
    /* sin conexión o sin permiso: se ignora */
  }
}
