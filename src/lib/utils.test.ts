import { describe, expect, it } from 'vitest';
import { cn, idempotencyKey, ilikePattern, initials, pageRange, safeNext } from './utils';

describe('safeNext (redirección después de ingresar)', () => {
  it('acepta rutas internas', () => {
    expect(safeNext('/inventario?deposito=1')).toBe('/inventario?deposito=1');
  });

  it.each([
    ['https://sitio-externo.test', 'URL absoluta'],
    ['//sitio-externo.test', 'protocolo relativo'],
    ['/\\sitio-externo.test', 'barra invertida'],
    ['/\t/sitio-externo.test', 'tab que el navegador descarta'],
    ['/\n/sitio-externo.test', 'salto de línea'],
    ['javascript:alert(1)', 'esquema javascript'],
    ['', 'vacío'],
  ])('rechaza %j (%s)', (value) => {
    expect(safeNext(value, '/panel')).toBe('/panel');
  });

  it('usa el valor por defecto con null', () => {
    expect(safeNext(null)).toBe('/');
  });
});

describe('ilikePattern', () => {
  it('escapa comodines y separadores de filtros de PostgREST', () => {
    expect(ilikePattern(' 50%_off\\ ')).toBe('%50\\%\\_off\\\\%');
    expect(ilikePattern('a,b(c)')).toBe('%a b c %');
  });
});

describe('utilidades', () => {
  it('pageRange calcula el rango inclusivo de cada página', () => {
    expect(pageRange(1)).toEqual([0, 24]);
    expect(pageRange(3, 10)).toEqual([20, 29]);
    expect(pageRange(0, 10)).toEqual([0, 9]);
  });

  it('idempotencyKey genera una clave distinta por intento', () => {
    const a = idempotencyKey('mov');
    expect(a).toMatch(/^mov:[0-9a-f-]{36}$/);
    expect(idempotencyKey('mov')).not.toBe(a);
  });

  it('initials y cn', () => {
    expect(initials('  ana  maría pérez')).toBe('AM');
    expect(initials('')).toBe('?');
    expect(cn('a', false, null, 'b')).toBe('a b');
  });
});
