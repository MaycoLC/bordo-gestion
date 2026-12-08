/**
 * Worker de Cloudflare: cabeceras de seguridad, CSP por entorno, caché,
 * endpoints /api y redacción de reportes CSP.
 */
import { describe, expect, it, vi } from 'vitest';
import { buildCsp, handleRequest, parseCspReports, redactUrl, supabaseOrigin, type Env } from '../../worker/app';

const SUPABASE = 'https://abcdefgh.supabase.co';

function env(overrides: Partial<Env> = {}): Env {
  return {
    SUPABASE_URL: SUPABASE,
    APP_ENV: 'test',
    ASSETS: {
      fetch: async (request: Request) => {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith('/assets/')) return new Response('console.log(1)', { headers: { 'Content-Type': 'text/javascript' } });
        return new Response('<!doctype html><div id="root"></div>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      },
    },
    ...overrides,
  };
}

describe('CSP', () => {
  it('permite solo el propio origen y el Supabase del entorno (https y wss)', () => {
    const csp = buildCsp(supabaseOrigin(SUPABASE), true);
    expect(csp).toContain(`connect-src 'self' ${SUPABASE} wss://abcdefgh.supabase.co`);
    expect(csp).toContain(`img-src 'self' data: blob: ${SUPABASE}`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('descarta una SUPABASE_URL insegura o inválida (falla cerrada)', () => {
    expect(supabaseOrigin('http://evil.example.com')).toBeNull();
    expect(supabaseOrigin('no es una url')).toBeNull();
    expect(supabaseOrigin(undefined)).toBeNull();
    expect(supabaseOrigin('http://127.0.0.1:54321')).toBe('http://127.0.0.1:54321');
    expect(supabaseOrigin(`${SUPABASE}/rest/v1?x=1`)).toBe(SUPABASE);
    expect(buildCsp(null, false)).toContain("connect-src 'self';");
  });
});

describe('respuestas estáticas', () => {
  it('agregan cabeceras de seguridad y HSTS solo con https', async () => {
    const res = await handleRequest(new Request('https://app.example.com/productos'), env());
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toContain(SUPABASE);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Permissions-Policy')).toContain('camera=(self)');
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=');
    expect(res.headers.get('Cache-Control')).toBe('no-cache');

    const local = await handleRequest(new Request('http://localhost:8787/'), env());
    expect(local.headers.get('Strict-Transport-Security')).toBeNull();
    expect(local.headers.get('Content-Security-Policy')).not.toContain('upgrade-insecure-requests');
  });

  it('cachea para siempre los archivos con hash', async () => {
    const res = await handleRequest(new Request('https://app.example.com/assets/index-abc123.js'), env());
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('las páginas con tokens de un solo uso no se cachean ni envían Referer', async () => {
    const res = await handleRequest(new Request('https://app.example.com/invitacion/0123456789abcdef0123456789abcdef'), env());
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
  });

  it('rechaza métodos que no son de lectura', async () => {
    const res = await handleRequest(new Request('https://app.example.com/', { method: 'POST', body: 'x' }), env());
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, HEAD');
  });
});

describe('/api', () => {
  it('health no expone la URL ni secretos', async () => {
    const res = await handleRequest(new Request('https://app.example.com/api/health'), env());
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body.status).toBe('ok');
    expect(body.supabaseConfigured).toBe(true);
    expect(JSON.stringify(body)).not.toContain('supabase.co');
    expect(res.headers.get('Content-Security-Policy')).toBeTruthy();
  });

  it('aplica el rate limiting', async () => {
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const res = await handleRequest(
      new Request('https://app.example.com/api/health', { headers: { 'CF-Connecting-IP': '203.0.113.9' } }),
      env({ API_RATE_LIMITER: limiter }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(limiter.limit).toHaveBeenCalledWith({ key: '203.0.113.9:/api/health' });
  });

  it('registra reportes CSP sin query strings ni tokens', async () => {
    const lines: string[] = [];
    const report = {
      'csp-report': {
        'document-uri': 'https://app.example.com/invitacion/0123456789abcdef0123456789abcdef?email=ana@example.com',
        'blocked-uri': 'https://tracker.example.net/pixel.gif?session=secreto',
        'effective-directive': 'img-src',
      },
    };
    const res = await handleRequest(
      new Request('https://app.example.com/api/csp-report', { method: 'POST', body: JSON.stringify(report) }),
      env(),
      (line) => lines.push(line),
    );
    expect(res.status).toBe(204);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('img-src');
    expect(lines[0]).toContain('/invitacion/:id');
    expect(lines[0]).not.toMatch(/0123456789abcdef|ana@example|secreto|\?/);
  });

  it('rechaza reportes demasiado grandes y rutas desconocidas', async () => {
    const big = await handleRequest(
      new Request('https://app.example.com/api/csp-report', { method: 'POST', body: 'x'.repeat(20_000) }),
      env(),
      () => undefined,
    );
    expect(big.status).toBe(413);
    const missing = await handleRequest(new Request('https://app.example.com/api/otra'), env());
    expect(missing.status).toBe(404);
  });
});

describe('utilidades', () => {
  it('entiende el formato de la Reporting API', () => {
    const parsed = parseCspReports(
      JSON.stringify([{ type: 'csp-violation', body: { effectiveDirective: 'script-src-elem', blockedURL: 'inline', documentURL: 'https://a.example/x' } }]),
    );
    expect(parsed).toEqual([{ directive: 'script-src-elem', blocked: 'inline', document: 'https://a.example/x', disposition: 'enforce' }]);
    expect(parseCspReports('no json')).toEqual([]);
  });

  it('redacta segmentos largos y valores raros', () => {
    expect(redactUrl('https://a.example/clientes/6f1c2d3e-0000-4000-8000-123456789abc/editar?x=1#y')).toBe('https://a.example/clientes/:id/editar');
    expect(redactUrl('<script>')).toBe('script');
    expect(redactUrl(42)).toBe('');
  });
});
