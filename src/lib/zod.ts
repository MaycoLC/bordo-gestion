import { z } from 'zod';

const toNumberOrNull = (v: unknown) => (v === '' || v === null || v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? null : Number(v));

/** Importe >= 0 (inputs de texto → número). */
export const money = z.coerce.number({ error: 'Ingresá un importe.' }).min(0, 'No puede ser negativo.').max(999_999_999_999, 'Importe demasiado grande.');

/** Cantidad > 0. */
export const quantity = z.coerce.number({ error: 'Ingresá una cantidad.' }).positive('Debe ser mayor a cero.').max(999_999_999, 'Cantidad demasiado grande.');

/** Número opcional >= 0 (vacío → null). */
export const optionalNumber = z.preprocess(toNumberOrNull, z.number({ error: 'Ingresá un número válido.' }).min(0, 'No puede ser negativo.').nullable());

/** Porcentaje 0–100. */
export const percent = z.coerce.number({ error: 'Ingresá un porcentaje.' }).min(0, 'Mínimo 0.').max(100, 'Máximo 100.');

/** Texto opcional: recorta y convierte "" en null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

/** Email opcional ("" → null). */
export const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === '' || z.email().safeParse(v).success, 'Ingresá un email válido.')
  .transform((v) => (v === '' ? null : v.toLowerCase()))
  .nullable()
  .optional();

/** UUID opcional desde un select ("" → null). */
export const optionalId = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional();

export const requiredId = (message: string) => z.string({ error: message }).min(1, message);
