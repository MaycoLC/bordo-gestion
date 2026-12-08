import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Lightbulb, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { formatDate, formatMoney, toNumber } from '@/lib/format';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useSupplierOptions, useWarehouses } from '@/features/shared/lookups';
import { PURCHASE_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel, TabNav } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';

const FILTERS = ['q', 'estado', 'proveedor', 'deposito', 'desde', 'hasta'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

export const PURCHASES_TABS = [
  { to: '/compras/ordenes', label: 'Órdenes de compra' },
  { to: '/compras/proveedores', label: 'Proveedores' },
  { to: '/compras/reposicion', label: 'Reposición sugerida' },
];

function ordersQuery(orgId: string, f: Filters, withCount = false) {
  let q = supabase
    .from('purchase_orders')
    .select('*, suppliers(name), warehouses(name)', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId);
  if (f.q) q = q.ilike('number', ilikePattern(f.q));
  if (f.estado === 'abiertas') q = q.in('status', ['ordered', 'partially_received']);
  else if (f.estado) q = q.eq('status', f.estado as Enums<'purchase_order_status'>);
  if (f.proveedor) q = q.eq('supplier_id', f.proveedor);
  if (f.deposito) q = q.eq('warehouse_id', f.deposito);
  if (f.desde) q = q.gte('order_date', f.desde);
  if (f.hasta) q = q.lte('order_date', f.hasta);
  return q;
}

export default function PurchaseOrdersPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const { values: f, page, set, setMany, hrefFor, clear } = useUrlFilters(FILTERS);
  const suppliers = useSupplierOptions();
  const warehouses = useWarehouses({ includeInactive: true });
  const [exporting, setExporting] = useState(false);
  const [from, to] = pageRange(page);

  const list = useQuery({
    queryKey: ['purchase-orders', orgId, f, page],
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const { data, count, error } = await ordersQuery(orgId, f, true).order('created_at', { ascending: false }).range(from, to);
      if (error) throw error;
      return { rows: data, count };
    },
  });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const { rows, truncated } = await fetchAllPages((a, b) => ordersQuery(orgId, f).order('order_date', { ascending: false }).order('id').range(a, b));
      if (truncated) toast.error(TRUNCATED_MESSAGE);
      downloadCsv(`ordenes-de-compra-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'Número', value: (r) => r.number },
        { header: 'Fecha', value: (r) => r.order_date },
        { header: 'Entrega estimada', value: (r) => r.expected_date },
        { header: 'Proveedor', value: (r) => r.suppliers?.name },
        { header: 'Depósito', value: (r) => r.warehouses?.name },
        { header: 'Estado', value: (r) => PURCHASE_STATUS[r.status].label },
        { header: 'Moneda', value: (r) => r.currency },
        { header: 'Subtotal', value: (r) => toNumber(r.subtotal) },
        { header: 'IVA', value: (r) => toNumber(r.tax_total) },
        { header: 'Total', value: (r) => toNumber(r.total) },
      ]);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };

  type Row = NonNullable<typeof list.data>['rows'][number];
  const columns: Column<Row>[] = [
    { key: 'number', header: 'Número', mobile: 'title', cell: (r) => r.number },
    { key: 'supplier', header: 'Proveedor', mobile: 'subtitle', cell: (r) => r.suppliers?.name },
    { key: 'warehouse', header: 'Depósito', mobile: 'meta', cell: (r) => r.warehouses?.name },
    { key: 'date', header: 'Fecha', mobile: 'meta', cell: (r) => formatDate(r.order_date, fmt) },
    { key: 'expected', header: 'Entrega estimada', mobile: 'hidden', cell: (r) => formatDate(r.expected_date, fmt) },
    { key: 'total', header: 'Total', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.total, { ...fmt, currency: r.currency }) },
    { key: 'status', header: 'Estado', mobile: 'badge', cell: (r) => <Badge tone={PURCHASE_STATUS[r.status].tone}>{PURCHASE_STATUS[r.status].label}</Badge> },
  ];

  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader
        title="Compras"
        description="Cotizaciones, órdenes a proveedores y recepciones parciales. Cada recepción suma stock con su movimiento."
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {can('purchases.write') && (
              <ButtonLink to="/compras/ordenes/nueva" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
                Nueva orden
              </ButtonLink>
            )}
          </>
        }
      />
      <TabNav label="Secciones de compras" items={PURCHASES_TABS} />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar orden" placeholder="Número de orden" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            <option value="abiertas">Pendientes de recibir</option>
            {Object.entries(PURCHASE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Proveedor" value={f.proveedor} onChange={(v) => set('proveedor', v)}>
            <option value="">Todos los proveedores</option>
            {suppliers.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Depósito" value={f.deposito} onChange={(v) => set('deposito', v)}>
            <option value="">Todos los depósitos</option>
            {warehouses.data?.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </FilterSelect>
          <DateRange from={f.desde} to={f.hasta} onChange={(r) => setMany({ desde: r.from, hasta: r.to })} />
        </Toolbar>
        <DataTable
          caption="Órdenes de compra"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/compras/ordenes/${r.id}`}
          rowLabel={(r) => `Ver orden ${r.number}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <EmptyState
                title="Ninguna orden coincide con los filtros"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="Todavía no hay órdenes de compra"
                description="Creá una orden o partí de la reposición sugerida según el stock mínimo."
                action={
                  <ButtonLink to="/compras/reposicion" size="sm" icon={<Lightbulb className="size-4" aria-hidden />}>
                    Ver reposición sugerida
                  </ButtonLink>
                }
              />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}
