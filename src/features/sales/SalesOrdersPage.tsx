import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { downloadCsv } from '@/lib/csv';
import { formatDate, formatMoney, toNumber } from '@/lib/format';
import { ilikePattern, pageRange, PAGE_SIZE } from '@/lib/utils';
import { useUrlFilters } from '@/lib/hooks';
import { fetchAllPages, TRUNCATED_MESSAGE } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { useWarehouses } from '@/features/shared/lookups';
import { SALES_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel } from '@/components/ui/layout';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState } from '@/components/ui/feedback';
import { DataTable, Pagination, type Column } from '@/components/ui/DataTable';
import { DateRange, FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import type { Enums } from '@/types/database';

const FILTERS = ['q', 'estado', 'cliente', 'deposito', 'desde', 'hasta'] as const;
type Filters = Record<(typeof FILTERS)[number], string>;

function ordersQuery(orgId: string, f: Filters, withCount = false) {
  let q = supabase
    .from('sales_orders')
    .select('*, customers(name), warehouses(name)', withCount ? { count: 'exact' } : undefined)
    .eq('organization_id', orgId);
  if (f.q) q = q.ilike('number', ilikePattern(f.q));
  if (f.estado === 'abiertos') q = q.in('status', ['confirmed', 'partially_shipped']);
  else if (f.estado) q = q.eq('status', f.estado as Enums<'sales_order_status'>);
  if (f.cliente) q = q.eq('customer_id', f.cliente);
  if (f.deposito) q = q.eq('warehouse_id', f.deposito);
  if (f.desde) q = q.gte('order_date', f.desde);
  if (f.hasta) q = q.lte('order_date', f.hasta);
  return q;
}

export default function SalesOrdersPage() {
  const { orgId, fmt, can } = useOrg();
  const toast = useToast();
  const { values: f, page, set, setMany, hrefFor, clear } = useUrlFilters(FILTERS);
  const warehouses = useWarehouses({ includeInactive: true });
  const [exporting, setExporting] = useState(false);
  const [from, to] = pageRange(page);

  const customer = useQuery({
    queryKey: ['customer-name', f.cliente],
    enabled: Boolean(f.cliente),
    queryFn: async () => unwrap(await supabase.from('customers').select('name').eq('id', f.cliente).single()),
  });

  const list = useQuery({
    queryKey: ['sales-orders', orgId, f, page],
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
      downloadCsv(`pedidos-${new Date().toISOString().slice(0, 10)}.csv`, rows, [
        { header: 'Número', value: (r) => r.number },
        { header: 'Fecha', value: (r) => r.order_date },
        { header: 'Cliente', value: (r) => r.customers?.name },
        { header: 'Depósito', value: (r) => r.warehouses?.name },
        { header: 'Estado', value: (r) => SALES_STATUS[r.status].label },
        { header: 'Moneda', value: (r) => r.currency },
        { header: 'Bruto', value: (r) => toNumber(r.subtotal) },
        { header: 'Descuentos', value: (r) => toNumber(r.discount_total) },
        { header: 'IVA', value: (r) => toNumber(r.tax_total) },
        { header: 'Total', value: (r) => toNumber(r.total) },
        ...(can('reports.read') ? [{ header: 'Costo', value: (r: (typeof rows)[number]) => toNumber(r.cost_total) }] : []),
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
    { key: 'customer', header: 'Cliente', mobile: 'subtitle', cell: (r) => r.customers?.name },
    { key: 'date', header: 'Fecha', mobile: 'meta', cell: (r) => formatDate(r.order_date, fmt) },
    { key: 'warehouse', header: 'Depósito', mobile: 'hidden', cell: (r) => r.warehouses?.name },
    { key: 'total', header: 'Total', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.total, { ...fmt, currency: r.currency }) },
    {
      key: 'status',
      header: 'Estado',
      mobile: 'badge',
      cell: (r) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge tone={SALES_STATUS[r.status].tone}>{SALES_STATUS[r.status].label}</Badge>
          {r.exchange_of && <Badge>Cambio</Badge>}
        </span>
      ),
    },
  ];

  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader
        title="Pedidos y presupuestos"
        description="Un presupuesto confirmado reserva stock; cada entrega lo descuenta. Son documentos internos, no facturas."
        actions={
          <>
            {can('reports.export') && (
              <Button variant="secondary" icon={<Download className="size-4" aria-hidden />} loading={exporting} onClick={exportCsv}>
                Exportar CSV
              </Button>
            )}
            {can('sales.write') && (
              <ButtonLink to="/ventas/pedidos/nuevo" variant="primary" icon={<Plus className="size-4" aria-hidden />}>
                Nuevo presupuesto
              </ButtonLink>
            )}
          </>
        }
      />
      <Panel>
        <Toolbar>
          <SearchBox label="Buscar pedido" placeholder="Número de pedido" value={f.q} onChange={(v) => set('q', v)} />
          <FilterSelect label="Estado" value={f.estado} onChange={(v) => set('estado', v)}>
            <option value="">Todos los estados</option>
            <option value="abiertos">Pendientes de entregar</option>
            {Object.entries(SALES_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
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
          {f.cliente && (
            <Button variant="ghost" size="sm" icon={<X className="size-4" aria-hidden />} onClick={() => set('cliente', '')}>
              Cliente: {customer.data?.name ?? '…'}
            </Button>
          )}
        </Toolbar>
        <DataTable
          caption="Pedidos y presupuestos"
          rows={list.data?.rows}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/ventas/pedidos/${r.id}`}
          rowLabel={(r) => `Ver pedido ${r.number}`}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error) : null}
          onRetry={() => void list.refetch()}
          empty={
            filtered ? (
              <EmptyState
                title="Ningún pedido coincide con los filtros"
                action={
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Quitar filtros
                  </Button>
                }
              />
            ) : (
              <EmptyState title="Todavía no hay pedidos" description="Armá un presupuesto; al confirmarlo se reserva el stock." />
            )
          }
          footer={<Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.count} hrefFor={hrefFor} />}
        />
      </Panel>
    </>
  );
}
