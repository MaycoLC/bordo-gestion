import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanLine, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { formatNumber, toNumber } from '@/lib/format';
import { cn, ilikePattern } from '@/lib/utils';
import { useDebounced } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useToast } from '@/components/ui/Toast';
import { BarcodeScanner, canScanWithCamera } from './BarcodeScanner';

export interface PickedVariant {
  variant_id: string;
  product_id: string;
  sku: string;
  barcode: string | null;
  name: string;
  cost_price: number;
  sale_price: number;
  tax_rate: number;
  track_expiry: boolean;
  unit: string | null;
  /** Stock del depósito indicado (si se pasó warehouseId). */
  on_hand?: number;
  available?: number;
}

const SELECT =
  'id, sku, barcode, name, is_default, cost_price, sale_price, products!inner(id, name, status, cost_price, sale_price, tax_rate, track_expiry, deleted_at, units_of_measure(code))';

function codeTerm(term: string): string {
  return term.trim().replace(/[",()\\*%]/g, '');
}

export async function searchVariants(orgId: string, term: string, options: { warehouseId?: string; onlyActive?: boolean } = {}): Promise<PickedVariant[]> {
  const code = codeTerm(term);
  if (code.length < 1) return [];
  const pattern = ilikePattern(term);
  const base = () => {
    let q = supabase
      .from('product_variants')
      .select(SELECT)
      .eq('organization_id', orgId)
      .eq('is_active', true)
      .is('deleted_at', null)
      .is('products.deleted_at', null);
    if (options.onlyActive !== false) q = q.eq('products.status', 'active');
    return q;
  };
  const [byCode, byName] = await Promise.all([
    base().or(`sku.ilike.${pattern},barcode.eq."${code}"`).limit(10),
    base().ilike('products.name', pattern).order('sku').limit(15),
  ]);
  const rows = [...unwrap(byCode), ...unwrap(byName)];
  const seen = new Set<string>();
  const items: PickedVariant[] = [];
  for (const v of rows) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    const p = v.products;
    items.push({
      variant_id: v.id,
      product_id: p.id,
      sku: v.sku,
      barcode: v.barcode,
      name: v.is_default ? p.name : `${p.name} · ${v.name}`,
      cost_price: toNumber(v.cost_price ?? p.cost_price),
      sale_price: toNumber(v.sale_price ?? p.sale_price),
      tax_rate: toNumber(p.tax_rate),
      track_expiry: p.track_expiry,
      unit: p.units_of_measure?.code ?? null,
    });
  }
  if (options.warehouseId && items.length > 0) {
    const balances = unwrap(
      await supabase
        .from('inventory_balances')
        .select('variant_id, on_hand, available')
        .eq('warehouse_id', options.warehouseId)
        .in(
          'variant_id',
          items.map((i) => i.variant_id),
        ),
    );
    const map = new Map(balances.map((b) => [b.variant_id, b]));
    for (const i of items) {
      i.on_hand = toNumber(map.get(i.variant_id)?.on_hand);
      i.available = toNumber(map.get(i.variant_id)?.available);
    }
  }
  return items.slice(0, 20);
}

function exactMatch(items: PickedVariant[], term: string): PickedVariant | undefined {
  const t = term.trim().toLowerCase();
  return items.find((i) => i.barcode?.toLowerCase() === t || i.sku.toLowerCase() === t);
}

interface ProductPickerProps {
  onSelect: (item: PickedVariant) => void;
  warehouseId?: string;
  onlyActive?: boolean;
  label?: string;
  disabled?: boolean;
}

/**
 * Buscador de productos por nombre, SKU o código de barras. Acepta lectores
 * de código (escriben el código + Enter) y la cámara del dispositivo.
 */
export function ProductPicker({ onSelect, warehouseId, onlyActive = true, label = 'Agregar producto', disabled }: ProductPickerProps) {
  const { orgId, fmt } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [scanning, setScanning] = useState(false);
  const debounced = useDebounced(term.trim(), 200);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-list`;

  const key = (t: string) => ['variant-search', orgId, t, warehouseId ?? '', onlyActive];
  const query = useQuery({
    queryKey: key(debounced),
    enabled: debounced.length >= 1,
    staleTime: 15_000,
    queryFn: () => searchVariants(orgId, debounced, { warehouseId, onlyActive }),
  });
  const results = debounced.length >= 1 ? (query.data ?? []) : [];

  const choose = (item: PickedVariant) => {
    onSelect(item);
    setTerm('');
    setOpen(false);
    setActive(0);
    inputRef.current?.focus();
  };

  const resolveCode = async (code: string) => {
    const items = await qc.fetchQuery({ queryKey: key(code.trim()), queryFn: () => searchVariants(orgId, code, { warehouseId, onlyActive }) });
    const match = exactMatch(items, code);
    if (match) choose(match);
    else {
      setTerm(code);
      setOpen(true);
      toast.error(`No hay un producto activo con el código ${code}.`);
    }
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-graphite">
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" aria-hidden />
          <input
            ref={inputRef}
            id={id}
            type="search"
            value={term}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            placeholder="Nombre, SKU o código de barras"
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
            onChange={(e) => {
              setTerm(e.target.value);
              setOpen(true);
              setActive(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(true);
                setActive((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const exact = debounced === term.trim() ? exactMatch(results, term) : undefined;
                if (exact) choose(exact);
                else if (debounced === term.trim() && results[active]) choose(results[active]);
                else if (term.trim()) void resolveCode(term);
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            className="h-10 w-full rounded-[var(--radius-control)] border border-line bg-white pr-3 pl-9 text-sm text-ink placeholder:text-zinc-500 hover:border-zinc-400 focus-visible:border-wine focus-visible:ring-2 focus-visible:ring-wine/20 focus-visible:outline-none disabled:bg-zinc-50"
          />
        </div>
        {canScanWithCamera() && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setScanning(true)}
            className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] border border-line bg-white text-graphite hover:bg-zinc-50"
            aria-label="Escanear código con la cámara"
          >
            <ScanLine className="size-5" aria-hidden />
          </button>
        )}
      </div>

      {open && debounced.length >= 1 && (
        <div className="absolute inset-x-0 top-full z-40 mt-1 max-h-80 overflow-y-auto rounded-[var(--radius-panel)] border border-line bg-white p-1 shadow-[var(--shadow-overlay)]">
          {query.isFetching && results.length === 0 && <p className="px-3 py-3 text-sm text-zinc-500">Buscando…</p>}
          {query.isError && <p className="px-3 py-3 text-sm text-danger">No se pudo buscar. Intentá de nuevo.</p>}
          {!query.isFetching && !query.isError && results.length === 0 && (
            <p className="px-3 py-3 text-sm text-zinc-500">Sin resultados para “{debounced}”.</p>
          )}
          {results.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Productos encontrados">
              {results.map((r, i) => (
                <li
                  key={r.variant_id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(r)}
                  onMouseMove={() => setActive(i)}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-md px-3 py-2', i === active ? 'bg-wine-50' : '')}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{r.name}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      {r.sku}
                      {r.barcode ? ` · ${r.barcode}` : ''}
                    </span>
                  </span>
                  {r.available !== undefined && (
                    <span className={cn('num shrink-0 text-xs', r.available > 0 ? 'text-zinc-600' : 'text-danger')}>
                      Disp. {formatNumber(r.available, fmt)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <BarcodeScanner
        open={scanning}
        onClose={() => setScanning(false)}
        onDetected={(code) => {
          setScanning(false);
          void resolveCode(code);
        }}
      />
    </div>
  );
}
