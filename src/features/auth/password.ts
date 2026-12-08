import { z } from 'zod';

/**
 * Política mínima de contraseñas del cliente. Configurá la misma (o más
 * estricta) en Supabase → Authentication → Policies, que es la que manda.
 */
export const passwordSchema = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres.')
  .max(72, 'La contraseña no puede superar 72 caracteres.')
  .regex(/[A-Za-z]/, 'Incluí al menos una letra.')
  .regex(/\d/, 'Incluí al menos un número.');
