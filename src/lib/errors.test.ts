import { describe, expect, it } from 'vitest';
import { toAppError, unwrap } from './errors';

describe('traducción de errores', () => {
  it('muestra el mensaje de negocio de la base con su código estable', () => {
    expect(toAppError({ code: 'P0001', message: 'No hay stock suficiente.', hint: 'insufficient_stock' })).toEqual({
      code: 'insufficient_stock',
      message: 'No hay stock suficiente.',
    });
  });

  it('no filtra detalles internos de errores de Postgres', () => {
    const e = toAppError({ code: '23505', message: 'duplicate key value violates unique constraint "products_sku_uq"' });
    expect(e.message).not.toMatch(/products_sku_uq/);
    expect(e.message).toMatch(/Ya existe/);
  });

  it('traduce rechazos de RLS y de privilegios', () => {
    expect(toAppError({ code: '42501', message: 'permission denied for table inventory_balances' }).code).toBe('42501');
    expect(toAppError({ message: 'new row violates row-level security policy for table "products"' }).code).toBe('forbidden');
  });

  it('traduce errores de autenticación y de red', () => {
    expect(toAppError({ name: 'AuthApiError', message: 'Invalid login credentials' }).message).toMatch(/email o la contraseña/);
    expect(toAppError(new TypeError('Failed to fetch')).code).toBe('network');
  });

  it('un error desconocido da un mensaje genérico', () => {
    expect(toAppError({ code: 'XX000', message: 'internal: stack trace…' }).message).toMatch(/inesperado/);
  });

  it('unwrap lanza el error o devuelve los datos', () => {
    expect(unwrap({ data: [1], error: null })).toEqual([1]);
    expect(() => unwrap({ data: null, error: { message: 'x' } })).toThrow();
  });
});
