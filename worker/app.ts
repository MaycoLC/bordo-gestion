/**
 * Lógica del Worker de Cloudflare que sirve la SPA.
 *
 * - Sirve los archivos estáticos de `dist` (binding ASSETS, con fallback SPA).
 * - Agrega cabeceras de seguridad a TODAS las respuestas, con una CSP que
 *   incluye la URL de Supabase de cada entorno (variable SUPABASE_URL).
 * - Expone /api/health y /api/csp-report con rate limiting.
 *
 * No usa tipos propios de Workers para poder probarse en Node (tests/worker).
 * No guarda secretos: SUPABASE_URL es pública (la misma que ve el navegador).
 */

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: AssetsBinding;
  /** URL del proyecto Supabase de este entorno (https://xxxx.supabase.co). */
  SUPABASE_URL?: string;
  /** production | staging | development (solo informativo en /api/health). */
  APP_ENV?: string;
  /** Binding de Rate Limiting de Workers (opcional en desarrollo). */
  API_RATE_LIMITER?: RateLimiter;
}

export type Logger = (line: string) => void;

const MAX_REPORT_BYTES = 16 * 1024;
const SENSITIVE_PATHS = [/^\/invitacion\//, /^\/restablecer/, /^\/recuperar/];

/** Origen de Supabase validado: https (o http solo en localhost para desarrollo). */
export function supabaseOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    if (url.protocol !== 'https:' && !local) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Content-Security-Policy estricta: sin scripts ni estilos en línea, sin eval y sin iframes. */
export function buildCsp(supabase: string | null, secure: boolean): string {
  const realtime = supabase ? supabase.replace(/^http/, 'ws') : null;
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'"]],
    ['style-src', ["'self'"]],
    ['img-src', ["'self'", 'data:', 'blob:', ...(supabase ? [supabase] : [])]],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'", ...(supabase && realtime ? [supabase, realtime] : [])]],
    ['media-src', ["'self'", 'blob:']],
    ['worker-src', ["'self'", 'blob:']],
    ['manifest-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['frame-src', ["'none'"]],
    ['frame-ancestors', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['report-uri', ['/api/csp-report']],
    ['report-to', ['csp']],
  ];
  const parts = directives.map(([name, values]) => `${name} ${values.join(' ')}`);
  if (secure) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

export function securityHeaders(origin: string, csp: string, secure: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': csp,
    'Reporting-Endpoints': `csp="${origin}/api/csp-report"`,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // La cámara se usa para leer códigos de barras; lo demás queda bloqueado.
    'Permissions-Policy':
      'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), browsing-topics=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
  if (secure) headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  return headers;
}

/** Quita query, fragmento y segmentos que parecen tokens o identificadores de una URL reportada. */
export function redactUrl(raw: unknown): string {
  if (typeof raw !== 'string' || raw === '') return '';
  try {
    const url = new URL(raw);
    const path = url.pathname
      .split('/')
      .map((segment) => (/^[A-Za-z0-9_-]{20,}$/.test(segment) ? ':id' : segment))
      .join('/');
    return `${url.origin}${path}`.slice(0, 200);
  } catch {
    // Valores como "inline", "eval" o "data".
    return raw.replace(/[^A-Za-z0-9:_-]/g, '').slice(0, 40);
  }
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  });
}

/** Extrae los campos útiles de un reporte CSP (formato report-uri o Reporting API). */
export function parseCspReports(text: string): Array<{ directive: string; blocked: string; document: string; disposition: string }> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const items: Array<Record<string, unknown>> = [];
  if (Array.isArray(data)) {
    for (const entry of data.slice(0, 20)) {
      if (entry && typeof entry === 'object' && (entry as { type?: unknown }).type === 'csp-violation') {
        const body = (entry as { body?: unknown }).body;
        if (body && typeof body === 'object') items.push(body as Record<string, unknown>);
      }
    }
  } else if (data && typeof data === 'object' && 'csp-report' in data) {
    const body = (data as Record<string, unknown>)['csp-report'];
    if (body && typeof body === 'object') items.push(body as Record<string, unknown>);
  }
  return items.map((b) => ({
    directive: String(b.effectiveDirective ?? b['effective-directive'] ?? b['violated-directive'] ?? '').slice(0, 60),
    blocked: redactUrl(b.blockedURL ?? b['blocked-uri']),
    document: redactUrl(b.documentURL ?? b['document-uri']),
    disposition: String(b.disposition ?? 'enforce').slice(0, 10),
  }));
}

async function handleApi(request: Request, env: Env, url: URL, log: Logger): Promise<Response> {
  if (env.API_RATE_LIMITER) {
    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const { success } = await env.API_RATE_LIMITER.limit({ key: `${ip}:${url.pathname}` });
    if (!success) return json({ error: 'rate_limited' }, 429, { 'Retry-After': '60' });
  }

  if (url.pathname === '/api/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' });
    return json({
      status: 'ok',
      environment: env.APP_ENV ?? 'production',
      supabaseConfigured: supabaseOrigin(env.SUPABASE_URL) !== null,
      time: new Date().toISOString(),
    });
  }

  if (url.pathname === '/api/csp-report') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    const declared = Number(request.headers.get('Content-Length') ?? '0');
    if (declared > MAX_REPORT_BYTES) return json({ error: 'payload_too_large' }, 413);
    const text = await request.text();
    if (text.length > MAX_REPORT_BYTES) return json({ error: 'payload_too_large' }, 413);
    for (const report of parseCspReports(text)) {
      // Solo datos técnicos redactados: sin query strings, tokens ni datos personales.
      log(JSON.stringify({ event: 'csp_violation', ...report }));
    }
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }

  return json({ error: 'not_found' }, 404);
}

export async function handleRequest(request: Request, env: Env, log: Logger = (line) => console.warn(line)): Promise<Response> {
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';
  const csp = buildCsp(supabaseOrigin(env.SUPABASE_URL), secure);

  let response: Response;
  if (url.pathname.startsWith('/api/')) {
    response = await handleApi(request, env, url, log);
  } else if (request.method !== 'GET' && request.method !== 'HEAD') {
    response = new Response('Método no permitido', { status: 405, headers: { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' } });
  } else {
    const asset = await env.ASSETS.fetch(request);
    response = new Response(asset.body, asset);
    const type = response.headers.get('Content-Type') ?? '';
    if (url.pathname.startsWith('/assets/') && response.status === 200) {
      // Archivos con hash en el nombre: se pueden cachear para siempre.
      response.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (type.includes('text/html')) {
      // index.html siempre se revalida para tomar la última versión desplegada.
      response.headers.set('Cache-Control', 'no-cache');
    }
  }

  for (const [name, value] of Object.entries(securityHeaders(url.origin, csp, secure))) {
    response.headers.set(name, value);
  }
  if (SENSITIVE_PATHS.some((re) => re.test(url.pathname))) {
    // Enlaces con tokens de un solo uso: ni caché ni Referer.
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
  }
  return response;
}
