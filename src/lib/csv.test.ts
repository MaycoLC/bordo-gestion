import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsv } from './csv';

describe('CSV', () => {
  it('neutraliza fórmulas para evitar inyección en Excel', () => {
    for (const payload of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd']) {
      expect(escapeCsvCell(payload).replace(/^"/, '')).toMatch(/^'/);
    }
  });

  it('no altera números negativos reales', () => {
    expect(escapeCsvCell(-5)).toBe('-5');
  });

  it('usa coma decimal con separador punto y coma', () => {
    expect(escapeCsvCell(1234.5)).toBe('1234,5');
    expect(escapeCsvCell(1234.5, ',')).toBe('1234.5');
  });

  it('entrecomilla separadores, comillas y saltos de línea', () => {
    expect(escapeCsvCell('a;b')).toBe('"a;b"');
    expect(escapeCsvCell('dijo "hola"')).toBe('"dijo ""hola"""');
    expect(escapeCsvCell('línea 1\nlínea 2')).toBe('"línea 1\nlínea 2"');
  });

  it('arma encabezado y filas con CRLF', () => {
    const csv = toCsv(
      [
        { sku: 'A-1', qty: 2.5, note: null },
        { sku: 'B-2', qty: 10, note: 'ok' },
      ],
      [
        { header: 'SKU', value: (r) => r.sku },
        { header: 'Cantidad', value: (r) => r.qty },
        { header: 'Nota', value: (r) => r.note },
      ],
    );
    expect(csv).toBe('SKU;Cantidad;Nota\r\nA-1;2,5;\r\nB-2;10;ok');
  });
});
