/**
 * Cálculo de totales de documentos con el mismo redondeo que la base
 * (private.recalc_purchase_order / private.recalc_sales_order). Sirve para
 * mostrar una vista previa; el total que vale es el que guarda la base.
 */
export interface TotalsLine {
  quantity: number;
  price: number;
  discountPct?: number;
  taxRate: number;
}

export interface DocumentTotals {
  gross: number;
  discount: number;
  net: number;
  tax: number;
  total: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function lineNet(line: TotalsLine): number {
  return round2(line.quantity * line.price * (1 - (line.discountPct ?? 0) / 100));
}

export function documentTotals(lines: TotalsLine[]): DocumentTotals {
  let gross = 0;
  let net = 0;
  let tax = 0;
  for (const l of lines) {
    const n = lineNet(l);
    gross += round2(l.quantity * l.price);
    net += n;
    tax += round2((n * l.taxRate) / 100);
  }
  gross = round2(gross);
  net = round2(net);
  tax = round2(tax);
  return { gross, discount: round2(gross - net), net, tax, total: round2(net + tax) };
}
