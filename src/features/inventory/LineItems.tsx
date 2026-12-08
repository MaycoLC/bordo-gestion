import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { IconButton } from '@/components/ui/Button';

/**
 * Tabla editable de renglones (transferencias, órdenes, pedidos). En móvil
 * cada renglón se apila; los inputs mantienen etiquetas accesibles.
 */
export function LineItemsTable<T extends { key: string; label: string; sublabel?: string }>({
  rows,
  columns,
  onRemove,
  caption,
  empty,
}: {
  rows: T[];
  columns: Array<{ header: string; align?: 'right'; className?: string; cell: (row: T) => ReactNode }>;
  onRemove?: (row: T) => void;
  caption: string;
  empty: ReactNode;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="max-md:hidden">
          <tr className="border-b border-line text-left text-xs text-zinc-500">
            <th scope="col" className="px-4 py-2 font-medium">
              Producto
            </th>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={`px-3 py-2 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>
                {c.header}
              </th>
            ))}
            {onRemove && (
              <th scope="col" className="w-12 px-2 py-2">
                <span className="sr-only">Quitar</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-b border-line last:border-0 max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2 max-md:px-4 max-md:py-3">
              <th scope="row" className="px-4 py-2 text-left font-normal max-md:col-span-2 max-md:p-0">
                <span className="block font-medium text-ink">{r.label}</span>
                {r.sublabel && <span className="block text-xs text-zinc-500">{r.sublabel}</span>}
              </th>
              {columns.map((c) => (
                <td key={c.header} className={`px-3 py-2 align-middle max-md:p-0 ${c.align === 'right' ? 'text-right max-md:text-left' : ''} ${c.className ?? ''}`}>
                  <span className="mb-1 block text-xs text-zinc-500 md:hidden">{c.header}</span>
                  {c.cell(r)}
                </td>
              ))}
              {onRemove && (
                <td className="px-2 py-2 text-right max-md:col-span-2 max-md:p-0">
                  <IconButton label={`Quitar ${r.label}`} onClick={() => onRemove(r)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Input numérico compacto para tablas de renglones. */
export function QtyInput({
  value,
  onChange,
  label,
  min = 0,
  max,
  step = 'any',
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  min?: number;
  max?: number;
  step?: string;
  invalid?: boolean;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => onChange(e.target.value)}
      className="num h-9 w-full min-w-20 rounded-[var(--radius-control)] border border-line bg-white px-2 text-right text-sm hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none aria-[invalid=true]:border-danger md:w-28"
    />
  );
}
