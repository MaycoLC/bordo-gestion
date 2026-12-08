import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
const { sanitizeErrorMessage, sanitizePath } = await import('./report-error');

describe('datos sensibles en el registro de errores', () => {
  it('quita emails, tokens, números largos y query strings del mensaje', () => {
    const raw = 'Fallo para ana.perez@empresa.com con token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abc en /x?code=123 DNI 30123456';
    const clean = sanitizeErrorMessage(raw);
    expect(clean).not.toMatch(/ana\.perez|eyJhbGci|30123456|code=/);
    expect(clean).toContain('[email]');
    expect(clean).toContain('[token]');
  });

  it('limita el largo del mensaje', () => {
    expect(sanitizeErrorMessage('x '.repeat(500)).length).toBeLessThanOrEqual(300);
  });

  it('reemplaza tokens de la ruta y conserva los UUID', () => {
    const token = 'a'.repeat(64);
    expect(sanitizePath(`/invitacion/${token}`)).toBe('/invitacion/:token');
    expect(sanitizePath('/productos/3f2b8c1e-1234-4abc-9def-0123456789ab')).toBe('/productos/3f2b8c1e-1234-4abc-9def-0123456789ab');
    expect(sanitizePath('/restablecer?code=secreto#access_token=abc')).toBe('/restablecer');
  });
});
