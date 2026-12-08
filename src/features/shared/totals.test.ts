import { describe, expect, it } from 'vitest';
import { documentTotals, lineNet } from './totals';

describe('totales de documentos', () => {
  it('aplica descuento por renglón e impuesto sobre el neto', () => {
    const t = documentTotals([
      { quantity: 3, price: 100, discountPct: 10, taxRate: 21 },
      { quantity: 1, price: 50, taxRate: 10.5 },
    ]);
    expect(t).toEqual({ gross: 350, discount: 30, net: 320, tax: 61.95, total: 381.95 });
  });

  it('redondea cada renglón a centavos como la base', () => {
    expect(lineNet({ quantity: 3, price: 0.335, taxRate: 0 })).toBe(1.01);
    expect(documentTotals([{ quantity: 1, price: 0.1, taxRate: 0 }, { quantity: 1, price: 0.2, taxRate: 0 }]).total).toBe(0.3);
  });

  it('un documento vacío suma cero', () => {
    expect(documentTotals([])).toEqual({ gross: 0, discount: 0, net: 0, tax: 0, total: 0 });
  });
});
