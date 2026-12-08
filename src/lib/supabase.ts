import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import { env } from './env';

export type Client = SupabaseClient<Database>;

/**
 * Cliente único de Supabase. Con la clave pública: todo acceso a datos queda
 * sujeto a RLS. Si falta configuración se crea igual con una URL inválida y la
 * app muestra la pantalla de configuración en lugar de fallar en silencio.
 */
export const supabase: Client = createClient<Database>(
  env.configured ? env.supabaseUrl : 'http://localhost:54321',
  env.configured ? env.supabaseAnonKey : 'not-configured',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
    global: { headers: { 'x-client-info': 'bordo-gestion/0.1' } },
  },
);
