/**
 * Traduce errores de Supabase/PostgREST a mensajes para la persona usuaria.
 * Las funciones de la base lanzan errores de negocio con `hint` = código
 * estable y `message` ya redactado en español: se muestran tal cual.
 * El resto se mapea a textos genéricos para no filtrar detalles internos.
 */
export interface AppError {
  code: string;
  message: string;
}

interface PostgrestLike {
  code?: string;
  message?: string;
  hint?: string | null;
  details?: string | null;
  status?: number;
  name?: string;
}

const pgCodes: Record<string, string> = {
  '23505': 'Ya existe un registro con ese valor (por ejemplo, el mismo SKU, código o nombre).',
  '23503': 'El registro está vinculado a otros datos o hace referencia a algo que no existe.',
  '23514': 'Algún dato no cumple el formato o el rango permitido. Revisá los campos.',
  '23502': 'Falta completar un dato obligatorio.',
  '42501': 'No tenés permiso para realizar esta acción.',
  'PGRST116': 'No se encontró el registro o no tenés acceso.',
  'PGRST301': 'Tu sesión venció. Volvé a iniciar sesión.',
  '22P02': 'Algún dato tiene un formato inválido.',
};

export function toAppError(error: unknown): AppError {
  if (!error) return { code: 'unknown', message: 'Ocurrió un error inesperado.' };
  if (typeof error === 'string') return { code: 'unknown', message: error };
  const e = error as PostgrestLike;

  if (e.code === 'P0001' && e.message) {
    return { code: e.hint ?? 'business', message: e.message };
  }
  if (e.message?.includes('row-level security')) {
    return { code: 'forbidden', message: 'No tenés permiso para realizar esta acción.' };
  }
  if (e.code && pgCodes[e.code]) {
    return { code: e.code, message: pgCodes[e.code] };
  }
  if (e.name === 'AuthApiError' || e.name === 'AuthError') {
    return { code: 'auth', message: authMessage(e.message ?? '') };
  }
  if (e.message === 'Failed to fetch' || e.name === 'TypeError') {
    return { code: 'network', message: 'No hay conexión con el servidor. Revisá tu conexión e intentá de nuevo.' };
  }
  return { code: e.code ?? 'unknown', message: 'Ocurrió un error inesperado. Intentá de nuevo en unos minutos.' };
}

function authMessage(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes('invalid login credentials')) return 'El email o la contraseña no son correctos.';
  if (m.includes('email not confirmed')) return 'Confirmá tu email con el enlace que te enviamos antes de ingresar.';
  if (m.includes('user already registered')) return 'Ya existe una cuenta con ese email. Probá ingresar o recuperar la contraseña.';
  if (m.includes('password should be')) return 'La contraseña no cumple los requisitos de seguridad.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Demasiados intentos. Esperá unos minutos y volvé a probar.';
  if (m.includes('same password')) return 'La nueva contraseña debe ser distinta de la anterior.';
  return 'No se pudo completar la autenticación. Intentá de nuevo.';
}

/** Lanza si la respuesta de Supabase trae error; devuelve los datos tipados. */
export function unwrap<R extends { data: unknown; error: unknown }>(result: R): Exclude<R['data'], null> {
  if (result.error) throw result.error;
  return result.data as Exclude<R['data'], null>;
}

/** Igual que unwrap, para consultas que pueden no devolver fila (maybeSingle). */
export function unwrapMaybe<R extends { data: unknown; error: unknown }>(result: R): R['data'] {
  if (result.error) throw result.error;
  return result.data;
}

export function errorMessage(error: unknown): string {
  return toAppError(error).message;
}
