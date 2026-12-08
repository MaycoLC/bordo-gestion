export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/** Clave de idempotencia para operaciones de stock (una por intento de envío). */
export function idempotencyKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

/** Escapa comodines para filtros ilike de PostgREST. */
export function ilikePattern(term: string): string {
  const clean = term.trim().replace(/[%_\\]/g, (c) => `\\${c}`).replace(/[,()]/g, ' ');
  return `%${clean}%`;
}

export const PAGE_SIZE = 25;

export function pageRange(page: number, size = PAGE_SIZE): [number, number] {
  const from = Math.max(0, (page - 1) * size);
  return [from, from + size - 1];
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

/**
 * Devuelve una ruta interna segura para redirigir después de ingresar.
 * Rechaza URLs absolutas o "//host" para evitar redirecciones abiertas.
 */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.includes('\\')) return fallback;
  // El parser de URL descarta tabs y saltos de línea: "/\t/sitio" terminaría como "//sitio".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return fallback;
  if (next.startsWith('//')) return fallback;
  return next;
}
