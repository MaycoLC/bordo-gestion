/**
 * Edge Function: envía por email el enlace de una invitación recién creada.
 *
 * Seguridad
 * - Exige el JWT del usuario (verify_jwt = true en supabase/config.toml).
 * - Comprueba con RLS, usando la sesión de quien llama, que puede ver la
 *   invitación (es decir, que tiene users.manage en esa organización).
 * - Verifica que el token corresponda al hash guardado: solo quien creó la
 *   invitación lo conoce (la base guarda únicamente su SHA-256).
 * - Un email por invitación y solo en los primeros 30 minutos: no sirve para
 *   enviar correos repetidos a terceros.
 * - La clave service_role se usa solo acá, en el servidor; nunca llega al navegador.
 * - No registra emails ni tokens en los logs.
 *
 * Secretos (supabase secrets set ...): APP_URL, RESEND_API_KEY, INVITE_FROM_EMAIL.
 * SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los provee Supabase.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';

const APP_URL = (Deno.env.get('APP_URL') ?? '').replace(/\/+$/, '');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const FROM = Deno.env.get('INVITE_FROM_EMAIL') ?? '';
const SEND_WINDOW_MS = 30 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[0-9a-f]{64}$/;

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (APP_URL && origin === APP_URL) headers['Access-Control-Allow-Origin'] = APP_URL;
  return headers;
}

function reply(status: number, body: Record<string, unknown>, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(origin) },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Comparación en tiempo constante para no filtrar información por tiempos. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, origin);

  if (!APP_URL || !RESEND_API_KEY || !FROM || !SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) {
    return reply(503, { error: 'email_not_configured' }, origin);
  }

  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reply(401, { error: 'auth_required' }, origin);

  const raw = await req.text();
  if (raw.length > 2048) return reply(413, { error: 'payload_too_large' }, origin);
  let invitationId = '';
  let token = '';
  try {
    const body = JSON.parse(raw) as { invitation_id?: unknown; token?: unknown };
    invitationId = typeof body.invitation_id === 'string' ? body.invitation_id : '';
    token = typeof body.token === 'string' ? body.token : '';
  } catch {
    return reply(400, { error: 'invalid_body' }, origin);
  }
  if (!UUID.test(invitationId) || !TOKEN.test(token)) return reply(400, { error: 'invalid_body' }, origin);

  // 1) Con la sesión de quien llama: RLS solo muestra invitaciones a quien tiene users.manage.
  const asUser = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const visible = await asUser.from('invitations').select('id').eq('id', invitationId).maybeSingle();
  if (visible.error || !visible.data) return reply(403, { error: 'forbidden' }, origin);

  // 2) Con service_role: datos completos para validar el token y armar el email.
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: inv, error } = await admin
    .from('invitations')
    .select('id, email, token_hash, expires_at, accepted_at, revoked_at, email_sent_at, created_at, organizations(name), roles(name)')
    .eq('id', invitationId)
    .maybeSingle();
  if (error || !inv) return reply(404, { error: 'not_found' }, origin);

  if (!safeEqual(await sha256Hex(token), inv.token_hash)) return reply(403, { error: 'forbidden' }, origin);
  const now = Date.now();
  if (inv.accepted_at || inv.revoked_at || Date.parse(inv.expires_at) <= now) return reply(410, { error: 'invitation_not_pending' }, origin);
  if (inv.email_sent_at) return reply(409, { error: 'already_sent' }, origin);
  if (now - Date.parse(inv.created_at) > SEND_WINDOW_MS) return reply(409, { error: 'send_window_expired' }, origin);

  // 3) Reserva atómica del envío: dos pedidos simultáneos no mandan dos emails.
  const claim = await admin
    .from('invitations')
    .update({ email_sent_at: new Date().toISOString() })
    .eq('id', inv.id)
    .is('email_sent_at', null)
    .select('id');
  if (claim.error || !claim.data?.length) return reply(409, { error: 'already_sent' }, origin);

  const org = (inv.organizations as { name?: string } | null)?.name ?? 'la organización';
  const role = (inv.roles as { name?: string } | null)?.name ?? 'un rol';
  const link = `${APP_URL}/invitacion/${token}`;
  const expires = new Date(inv.expires_at).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

  const text = [
    `Te invitaron a ${org} con el rol ${role}.`,
    '',
    `Para aceptar, ingresá o creá tu cuenta con este mismo email y abrí este enlace: ${link}`,
    '',
    `El enlace vence el ${expires} y se usa una sola vez. Si no esperabas esta invitación, ignorá este mensaje.`,
  ].join('\n');
  const html = `<!doctype html><html lang="es"><body style="font-family:system-ui,sans-serif;color:#101010;line-height:1.5">
<p>Te invitaron a <strong>${escapeHtml(org)}</strong> con el rol <strong>${escapeHtml(role)}</strong>.</p>
<p>Para aceptar, ingresá o creá tu cuenta con este mismo email y abrí el enlace:</p>
<p><a href="${escapeHtml(link)}" style="color:#800020">Aceptar la invitación</a></p>
<p style="color:#52525b;font-size:14px">El enlace vence el ${escapeHtml(expires)} y se usa una sola vez. Si no esperabas esta invitación, ignorá este mensaje.</p>
</body></html>`;

  const sent = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [inv.email], subject: `Invitación a ${org}`, text, html }),
  });
  if (!sent.ok) {
    // Se libera la reserva para poder reintentar dentro de la ventana.
    await admin.from('invitations').update({ email_sent_at: null }).eq('id', inv.id);
    console.error(JSON.stringify({ event: 'invitation_email_failed', status: sent.status }));
    return reply(502, { error: 'email_provider_error' }, origin);
  }
  return reply(200, { sent: true }, origin);
});
