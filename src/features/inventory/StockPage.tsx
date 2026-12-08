import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, ClipboardCheck, Download, PackagePlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { pageOrAll, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { formatMoney, formatNumber, toNumber } from '@/lib/format';
import { cn, ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useWarehouses } from '@/features/shared/lookups';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import { matchingVariantIds, VARIANT_EMBED, variantLabel } from './shared';

const FILTERS = ['q', 'deposito', 'alerta'] as const;
type F = Record<(typeof FILTERS)[number], string>;

interface StockRow {
  key: string;
  href: string;
  name: string;
  sku: string;
  unit: string;
  on_hand: number;
  reserved: number;
  committed: number;
  in_transit: number;
  available: number;
  value: number;
  low: boolean;
}

async function byProduct(orgId: string, f: F, range?: [number, number]) {
  let q = supabase.from('v_product_stock').select('*', { count: 'exact' }).eq('organization_id', orgId).neq('status', 'discontinued');
  if (f.q) {
    const p = ilikePattern(f.q);
    q = q.or(`name.ilike.${p},sku.ilike.${p},barcode.ilike.${p}`);
  }
  if (f.alerta === 'bajo') q = q.eq('is_low_stock', true);
  if (f.alerta === 'sin') q = q.lte('available', 0);
  q = q.order('name');
  const { data, count, truncated } = await pageOrAll(q, range);
  const rows: StockRow[] = data.map((r) => ({
    key: r.product_id!,
    href: `/productos/${r.product_id}`,
    name: r.name ?? '',
    sku: r.sku ?? '',
    unit: r.unit_code ?? '',
    on_hand: toNumber(r.on_hand),
    reserved: toNumber(r.reserved),
    committed: toNumber(r.committed),
    in_transit: toNumber(r.in_transit),
    available: toNumber(r.available),
    value: toNumber(r.stock_value),
    low: Boolean(r.is_low_stock),
  }));
  return { rows, count, truncated };
}

async function byWarehouse(orgId: string, f: F, range?: [number, number]) {
  let ids: string[] | null = null;
  if (f.q) {
    ids = await matchingVariantIds(orgId, f.q);
    if (ids.length === 0) return { rows: [] as StockRow[], count: 0, truncated: false };
  }
  let q = supabase
    .from('inventory_balances')
    .select(`*, ${VARIANT_EMBED}`, { count: 'exact' })
    .eq('organization_id', orgId)
    .eq('warehouse_id', f.deposito);
  if (ids) q = q.in('variant_id', ids);
  if (f.alerta === 'sin') q = q.lte('available', 0);
  q = q.order('on_hand', { ascending: false });
  const { data, count, truncated } = await pageOrAll(q, range);
  const rows: StockRow[] = data.map((b) => {
    const v = b.product_variants as unknown as { sku: string; name: string; is_default: boolean; product_id: string; products: { name: string; units_of_measure: { code: string } | null } | null };
    return {
      key: b.id,
      href: `/productos/${v?.product_id}`,
      name: variantLabel(v),
      sku: v?.sku ?? '',
      unit: v?.products?.units_of_measure?.code ?? '',
      on_hand: toNumber(b.on_hand),
      reserved: toNumber(b.reserved),
      committed: toNumber(b.committed),
      in_transit: toNumber(b.in_transit),
      available: toNumber(b.available),
      value: Math.max(toNumber(b.on_hand), 0) * toNumber(b.avg_cost),
      low: false,
    };
  });
  return { rows, count, truncated };
}

export default function StockPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const warehouses = useWarehouses();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const [exporting, setExporting] = useState(false);
  const range = pageRange(page);
  const load = (r?: [number, number]) => (f.deposito ? byWarehouse(orgId, f, r) : byProduct(orgId, f, r));

  const list = useQuery({
    queryKey: ['stock', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: () => load(range),
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await load();
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      const wh = warehouses.data?.find((w) => w.id === f.deposito)?.name ?? 'todos';
      downloadCsv(`stock-${wh}-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'SKU', value: (r) => r.sku },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Unidad', value: (r) => r.unit },
        { header: 'En stock', value: (r) => r.on_hand },
        { header: 'Reservado', value: (r) => r.reserved },
        { header: 'Comprometido', value: (r) => r.committed },
        { header: 'Disponible', value: (r) => r.available },
        { header: 'En tránsito', value: (r) => r.in_transit },
        { header: 'Valor', value: (r) => Math.round(r.value * 100) / 100 },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<StockRow>[] = [
    {
      key: 'name',
      header: 'Producto',
      mobile: 'title',
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium text-ink">{r.name}</span>
          <span className="block text-xs text-zinc-500">{r.sku}</span>
        </span>
      ),
    },
    { key: 'on_hand', header: 'En stock', align: 'right', mobile: 'meta', cell: (r) => `${formatNumber(r.on_hand, fmt)} ${r.unit}` },
    { key: 'reserved', header: 'Reservado', align: 'right', mobile: 'hidden', cell: (r) => formatNumber(r.reserved + r.committed, fmt) },
    {
      key: 'available',
      header: 'Disponible',
      align: 'right',
      mobile: 'meta',
      cell: (r) => <span className={cn('font-semibold', r.available <= 0 ? 'text-danger' : r.low ? 'text-warn' : 'text-ink')}>{formatNumber(r.available, fmt)}</span>,
    },
    { key: 'in_transit', header: 'En tránsito', align: 'right', mobile: 'hidden', cell: (r) => (r.in_transit ? formatNumber(r.in_transit, fmt) : '—') },
    { key: 'value', header: 'Valor', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.value, fmt) },
  ];

  return (
    <>
      <PageHeader
        title="Stock"
        description="Disponible = en stock − reservado por pedidos − comprometido en transferencias."
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {can('inventory.count') && (
              <ButtonLink to="/inventario/conteos" icon={<ClipboardCheck className="size-4" aria-hidden />}>
                Inventario físico
              </ButtonLink>
            )}
            {can('inventory.transfer') && (
              <ButtonLink to="/inventario/transferencias/nueva" icon={<ArrowLeftRight className="size-4" aria-hidden />}>
                Transferir
              </ButtonLink>
            )}
            {(can('inventory.move') || can('inventory.adjust')) && (
              <ButtonLink to="/inventario/movimientos/nuevo" variant="primary" icon={<PackagePlus className="size-4" aria-hidden />}>
                Registrar movimiento
              </ButtonLink>
            )}
          </>
        }
      />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar en el stock" placeholder="Nombre, SKU o código" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Depósito" value={f.deposito} onChange={(v) => set('deposito', v)}>
            <option value="">Todos los depósitos (por producto)</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Alertas" value={f.alerta} onChange={(v) => set('alerta', v)}>
            <option value="">Cualquier stock</option>
            {!f.deposito && <option value="bajo">Bajo el mínimo</option>}
            <option value="sin">Sin disponible</option>
          </FilterSelect>
        </Toolbar>
        <DataTable
          caption="Stock"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.key}
          rowHref={(r) => r.href}
          rowLabel={(r) => `Ver ${r.name}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            <EmptyState
              title={Object.values(f).some(Boolean) ? 'Nada coincide con los filtros' : 'Todavía no hay stock registrado'}
              action={
                Object.values(f).some(Boolean) ? (
                  <Button variant="secondary" onClick={clear}>
                    Limpiar filtros
                  </Button>
                ) : undefined
              }
            />
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}


