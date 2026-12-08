import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download, PackagePlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { pageOrAll, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { formatDateTime, formatMoney, formatNumber, nextDate, startOfDayInZone, toNumber } from '@/lib/format';
import { cn, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { useOrg } from '@/features/org/OrgProvider';
import { useMemberNames, useWarehouses } from '@/features/shared/lookups';
import { MOVEMENT_TYPES } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';
import { matchingVariantIds, productVariantIds, referenceLink, VARIANT_EMBED, variantLabel } from './shared';

const FILTERS = ['q', 'producto', 'deposito', 'tipo', 'desde', 'hasta'] as const;
type F = Record<(typeof FILTERS)[number], string>;

async function fetchMovements(orgId: string, f: F, timeZone: string, range?: [number, number]) {
  let ids: string[] | null = null;
  if (f.producto) ids = await productVariantIds(f.producto);
  else if (f.q) ids = await matchingVariantIds(orgId, f.q);
  if (ids && ids.length === 0) return { rows: [], count: 0, truncated: false };

  let q = supabase
    .from('inventory_movements')
    .select(`id, movement_type, quantity, balance_after, unit_cost, occurred_at, reason, lot_code, expires_at, reference_type, reference_id, created_by, warehouses(name), ${VARIANT_EMBED}`, {
      count: 'exact',
    })
    .eq('organization_id', orgId);
  if (ids) q = q.in('variant_id', ids);
  if (f.deposito) q = q.eq('warehouse_id', f.deposito);
  if (f.tipo) q = q.eq('movement_type', f.tipo as Enums<'movement_type'>);
  // Límites del día en la zona horaria de la organización (no la del navegador).
  if (f.desde) q = q.gte('occurred_at', startOfDayInZone(f.desde, timeZone));
  if (f.hasta) q = q.lt('occurred_at', startOfDayInZone(nextDate(f.hasta), timeZone));
  q = q.order('occurred_at', { ascending: false }).order('created_at', { ascending: false });
  const { data, count, truncated } = await pageOrAll(q, range);
  return { rows: data, count, truncated };
}

type Row = Awaited<ReturnType<typeof fetchMovements>>['rows'][number];

export default function MovementsPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const warehouses = useWarehouses({ includeInactive: true });
  const members = useMemberNames();
  const { values: f, page, set, hrefFor, clear } = useUrlFilters(FILTERS);
  const [exporting, setExporting] = useState(false);

  const list = useQuery({
    queryKey: ['movements', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: () => fetchMovements(orgId, f, fmt.timeZone, pageRange(page)),
  });

  const product = useQuery({
    queryKey: ['product-name', f.producto],
    enabled: Boolean(f.producto),
    queryFn: async () => (await supabase.from('products').select('name').eq('id', f.producto).single()).data?.name ?? null,
  });

  const who = (id: string | null) => (id ? (members.data?.get(id) ?? 'Usuario') : 'Sistema');

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchMovements(orgId, f, fmt.timeZone);
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`movimientos-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'Fecha', value: (r) => r.occurred_at },
        { header: 'SKU', value: (r) => r.product_variants?.sku },
        { header: 'Producto', value: (r) => variantLabel(r.product_variants) },
        { header: 'Depósito', value: (r) => r.warehouses?.name },
        { header: 'Tipo', value: (r) => MOVEMENT_TYPES[r.movement_type].label },
        { header: 'Cantidad', value: (r) => toNumber(r.quantity) },
        { header: 'Saldo', value: (r) => toNumber(r.balance_after) },
        { header: 'Costo unitario', value: (r) => toNumber(r.unit_cost) },
        { header: 'Lote', value: (r) => r.lot_code },
        { header: 'Vencimiento', value: (r) => r.expires_at },
        { header: 'Motivo / referencia', value: (r) => r.reason },
        { header: 'Usuario', value: (r) => who(r.created_by) },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Row>[] = [
    {
      key: 'product',
      header: 'Producto',
      mobile: 'title',
      cell: (r) => (
        <span className="block min-w-0">
          <span className="block truncate font-medium text-ink">{variantLabel(r.product_variants)}</span>
          <span className="block text-xs text-zinc-500">
            {r.product_variants?.sku}
            {r.lot_code ? ` · lote ${r.lot_code}` : ''}
          </span>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Movimiento',
      mobile: 'subtitle',
      cell: (r) => {
        const link = referenceLink(r.reference_type, r.reference_id);
        return (
          <span className="block min-w-0">
            <span className="block">{MOVEMENT_TYPES[r.movement_type].label}</span>
            <span className="block truncate text-xs text-zinc-500" title={r.reason ?? undefined}>
              {link ? (
                <Link to={link} className="relative z-10 text-wine hover:underline">
                  {r.reason ?? 'Ver documento'}
                </Link>
              ) : (
                r.reason
              )}
            </span>
          </span>
        );
      },
    },
    { key: 'warehouse', header: 'Depósito', mobile: 'meta', cell: (r) => r.warehouses?.name },
    {
      key: 'qty',
      header: 'Cantidad',
      align: 'right',
      mobile: 'meta',
      cell: (r) => (
        <span className={cn('font-semibold', toNumber(r.quantity) >= 0 ? 'text-ok' : 'text-danger')}>
          {toNumber(r.quantity) > 0 ? '+' : ''}
          {formatNumber(r.quantity, fmt)}
        </span>
      ),
    },
    { key: 'balance', header: 'Saldo', align: 'right', mobile: 'hidden', cell: (r) => formatNumber(r.balance_after, fmt) },
    { key: 'cost', header: 'Costo unit.', align: 'right', mobile: 'hidden', cell: (r) => formatMoney(r.unit_cost, fmt) },
    {
      key: 'when',
      header: 'Fecha y usuario',
      mobile: 'meta',
      cell: (r) => (
        <span className="block">
          <span className="block whitespace-nowrap">{formatDateTime(r.occurred_at, fmt)}</span>
          <span className="block truncate text-xs text-zinc-500">{who(r.created_by)}</span>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Movimientos de stock"
        description="Historial inmutable: cada cambio de stock queda registrado con su origen, usuario y saldo resultante."
        meta={
          f.producto && (
            <span className="inline-flex items-center gap-2 rounded-full bg-wine-50 px-3 py-1 text-xs text-wine">
              Producto: {product.data ?? '…'}
              <button type="button" className="font-semibold hover:underline" onClick={() => set('producto', '')}>
                Quitar filtro
              </button>
            </span>
          )
        }
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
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
          {!f.producto && <SearchBox label="Buscar por producto" placeholder="Nombre, SKU o código" value={f.q} onChange={(v) => set('q', v)} />}
          <FilterSelect label="Depósito" value={f.deposito} onChange={(v) => set('deposito', v)}>
            <option value="">Todos los depósitos</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Tipo de movimiento" value={f.tipo} onChange={(v) => set('tipo', v)}>
            <option value="">Todos los tipos</option>
            {Object.entries(MOVEMENT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
          <div className="flex items-center gap-2">
            <label className="text-[13px] text-zinc-600" htmlFor="mov-desde">
              Desde
            </label>
            <input
              id="mov-desde"
              type="date"
              value={f.desde}
              max={f.hasta || undefined}
              onChange={(e) => set('desde', e.target.value)}
              className="h-9 rounded-[var(--radius-control)] border border-line bg-white px-2 text-sm"
            />
            <label className="text-[13px] text-zinc-600" htmlFor="mov-hasta">
              hasta
            </label>
            <input
              id="mov-hasta"
              type="date"
              value={f.hasta}
              min={f.desde || undefined}
              onChange={(e) => set('hasta', e.target.value)}
              className="h-9 rounded-[var(--radius-control)] border border-line bg-white px-2 text-sm"
            />
          </div>
        </Toolbar>
        <DataTable
          caption="Movimientos de stock"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            <EmptyState
              title={Object.values(f).some(Boolean) ? 'Ningún movimiento coincide con los filtros' : 'Todavía no hay movimientos'}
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
