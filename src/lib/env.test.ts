import { describe, expect, it } from 'vitest';
import { readEnv } from './env';

const jwt = (role: string) => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.y`;

describe('configuración pública del frontend', () => {
  it('acepta la URL https y la clave pública', () => {
    const env = readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('anon') });
    expect(env.configured).toBe(true);
    expect(env.problem).toBeNull();
    expect(env.appName).toBe('Bordó');
    expect(env.inviteEmails).toBe(false);
  });

  it('se niega a usar una clave de servicio en el navegador', () => {
    expect(readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('service_role') }).configured).toBe(false);
    expect(readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_secret_123' }).configured).toBe(false);
  });

  it('acepta claves publishable', () => {
    expect(readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'sb_publishable_123' }).configured).toBe(true);
  });

  it('exige https salvo en localhost', () => {
    expect(readEnv({ VITE_SUPABASE_URL: 'http://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' }).configured).toBe(false);
    expect(readEnv({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'k' }).configured).toBe(true);
  });

  it('informa qué falta', () => {
    expect(readEnv({}).problem).toMatch(/VITE_SUPABASE_URL/);
  });

  it('activa el envío de invitaciones solo con "true"', () => {
    const base = { VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'k' };
    expect(readEnv({ ...base, VITE_INVITE_EMAILS: 'true' }).inviteEmails).toBe(true);
    expect(readEnv({ ...base, VITE_INVITE_EMAILS: '1' }).inviteEmails).toBe(false);
  });
});
