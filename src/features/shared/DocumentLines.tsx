import { formatMoney, formatNumber, toNumber } from '@/lib/format';
import { useOrg } from '@/features/org/OrgProvider';
import { EmptyState } from '@/components/ui/feedback';
import { LineItemsTable, QtyInput } from '@/features/inventory/LineItems';
import { documentTotals, lineNet, type DocumentTotals } from './totals';

/** Renglón editable de una orden de compra o un pedido de venta. */
export interface DocLine {
  key: string;
  /** Id del renglón ya guardado (para editar sin recrearlo). */
  id?: string;
  variant_id: string;
  label: string;
  sublabel: string;
  quantity: string;
  price: string;
  discount_pct: string;
  tax_rate: string;
  /** Disponible en el depósito elegido (solo ventas). */
  available?: number;
}

export function lineToTotals(l: DocLine) {
  return { quantity: toNumber(l.quantity), price: toNumber(l.price), discountPct: toNumber(l.discount_pct), taxRate: toNumber(l.tax_rate) };
}

export function totalsOf(lines: DocLine[]): DocumentTotals {
  return documentTotals(lines.map(lineToTotals));
}

/** Primer problema de validación de los renglones, o null. */
export function validateLines(lines: DocLine[]): string | null {
  if (lines.length === 0) return 'Agregá al menos un producto.';
  for (const l of lines) {
    if (!(toNumber(l.quantity) > 0)) return `Revisá la cantidad de ${l.label}.`;
    if (l.price === '' || toNumber(l.price) < 0) return `Revisá el importe de ${l.label}.`;
    const d = toNumber(l.discount_pct);
    if (d < 0 || d > 100) return `El descuento de ${l.label} debe estar entre 0 y 100.`;
    const t = toNumber(l.tax_rate);
    if (t < 0 || t > 100) return `El IVA de ${l.label} debe estar entre 0 y 100.`;
  }
  return null;
}

export function DocumentLinesEditor({
  lines,
  onChange,
  priceLabel,
  withDiscount = false,
  showAvailable = false,
}: {
  lines: DocLine[];
  onChange: (lines: DocLine[]) => void;
  priceLabel: string;
  withDiscount?: boolean;
  showAvailable?: boolean;
}) {
  const { fmt } = useOrg();
  const update = (key: string, patch: Partial<DocLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <LineItemsTable
      caption="Productos del documento"
      rows={lines}
      onRemove={(r) => onChange(lines.filter((l) => l.key !== r.key))}
      empty={<EmptyState title="Sin productos" description="Buscá por nombre, SKU o escaneá el código de barras para agregar." className="py-8" />}
      columns={[
        {
          header: 'Cantidad',
          align: 'right',
          cell: (r) => (
            <span className="block">
              <QtyInput label={`Cantidad de ${r.label}`} value={r.quantity} invalid={!(toNumber(r.quantity) > 0)} onChange={(v) => update(r.key, { quantity: v })} />
              {showAvailable && r.available !== undefined && (
                <span className={`mt-0.5 block text-xs ${toNumber(r.quantity) > r.available ? 'font-medium text-warn' : 'text-zinc-500'}`}>
                  Disponible {formatNumber(r.available, fmt)}
                </span>
              )}
            </span>
          ),
        },
        {
          header: priceLabel,
          align: 'right',
          cell: (r) => <QtyInput label={`${priceLabel} de ${r.label}`} value={r.price} onChange={(v) => update(r.key, { price: v })} />,
        },
        ...(withDiscount
          ? [
              {
                header: 'Desc. %',
                align: 'right' as const,
                cell: (r: DocLine) => (
                  <QtyInput label={`Descuento de ${r.label}`} value={r.discount_pct} max={100} onChange={(v) => update(r.key, { discount_pct: v })} />
                ),
              },
            ]
          : []),
        {
          header: 'IVA %',
          align: 'right',
          cell: (r) => <QtyInput label={`IVA de ${r.label}`} value={r.tax_rate} max={100} onChange={(v) => update(r.key, { tax_rate: v })} />,
        },
        {
          header: 'Subtotal',
          align: 'right',
          cell: (r) => <span className="num font-medium">{formatMoney(lineNet(lineToTotals(r)), fmt)}</span>,
        },
      ]}
    />
  );
}

/** Resumen de importes (vista previa o documento guardado). */
export function TotalsSummary({ totals, currency, withDiscount = false }: { totals: DocumentTotals; currency?: string; withDiscount?: boolean }) {
  const { fmt } = useOrg();
  const f = currency ? { ...fmt, currency } : fmt;
  return (
    <dl className="ml-auto w-full max-w-xs space-y-1.5 p-4 text-sm">
      {withDiscount && totals.discount > 0 && (
        <>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-600">Bruto</dt>
            <dd className="num">{formatMoney(totals.gross, f)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-600">Descuentos</dt>
            <dd className="num">−{formatMoney(totals.discount, f)}</dd>
          </div>
        </>
      )}
      <div className="flex justify-between gap-4">
        <dt className="text-zinc-600">Subtotal</dt>
        <dd className="num">{formatMoney(totals.net, f)}</dd>
      </div>
      <div className="flex justify-between gap-4">
        <dt className="text-zinc-600">IVA</dt>
        <dd className="num">{formatMoney(totals.tax, f)}</dd>
      </div>
      <div className="flex justify-between gap-4 border-t border-line pt-1.5 text-base font-semibold">
        <dt>Total</dt>
        <dd className="num">{formatMoney(totals.total, f)}</dd>
      </div>
    </dl>
  );
}
