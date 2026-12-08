import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { errorMessage, unwrap } from '@/lib/errors';
import { downloadCsv, type CsvColumn } from '@/lib/csv';
import { daysAgo, formatDate, formatMoney, formatNumber, formatPercent, isoDate, toNumber } from '@/lib/format';
import { useUrlFilters } from '@/lib/hooks';
import { periodNote } from '@/lib/periods';
import { fetchAllPages } from '@/lib/fetch-all';
import { useOrg } from '@/features/org/OrgProvider';
import { categoryPath, useCategories, useWarehouses } from '@/features/shared/lookups';
import { MOVEMENT_TYPES } from '@/features/shared/labels';
import { PageHeader, Panel, Stat, Tabs } from '@/components/ui/layout';
import { Button } from '@/components/ui/Button';
import { Callout, EmptyState, ErrorState, LoadingBlock } from '@/components/ui/feedback';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { DateRange, FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { useToast } from '@/components/ui/Toast';
import { ColumnChart, InlineMeter, LineChart } from '@/components/charts/charts';
import { PrintHeader } from '@/components/shell/PrintHeader';
import type { Permission } from '@/app/permissions';

const FILTERS = ['reporte', 'desde', 'hasta', 'deposito', 'categoria', 'dias'] as const;

type ReportKey = 'ventas' | 'productos' | 'rentabilidad' | 'valorizacion' | 'rotacion' | 'inmovilizados' | 'movimientos' | 'compras' | 'finanzas';

interface ReportDef {
  key: ReportKey;
  label: string;
  /** Permisos necesarios para leer los datos de origen (la base los vuelve a exigir con RLS). */
  needs: Permission[];
  dates?: boolean;
  warehouse?: boolean;
  category?: boolean;
  days?: boolean;
}

const REPORTS: ReportDef[] = [
  { key: 'ventas', label: 'Ventas', needs: ['sales.read'], dates: true, warehouse: true },
  { key: 'productos', label: 'Más vendidos', needs: ['sales.read', 'inventory.read'], dates: true, warehouse: true, category: true },
  { key: 'rentabilidad', label: 'Rentabilidad', needs: ['sales.read', 'inventory.read', 'finance.read'], dates: true },
  { key: 'valorizacion', label: 'Valorización', needs: ['inventory.read'], warehouse: true, category: true },
  { key: 'rotacion', label: 'Rotación', needs: ['inventory.read'], dates: true },
  { key: 'inmovilizados', label: 'Sin movimiento', needs: ['inventory.read'], days: true },
  { key: 'movimientos', label: 'Movimientos', needs: ['inventory.read'], dates: true, warehouse: true },
  { key: 'compras', label: 'Compras por proveedor', needs: ['purchases.read'], dates: true },
  { key: 'finanzas', label: 'Finanzas', needs: ['finance.read'], dates: true },
];

interface Params {
  from: string;
  to: string;
  warehouseId: string;
  categoryId: string;
  days: number;
}

/** Agrupa por día, semana o mes según el largo del rango. */
function bucketFor(from: string, to: string): 'day' | 'week' | 'month' {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days <= 62 ? 'day' : days <= 210 ? 'week' : 'month';
}

export default function ReportsPage() {
  const { fmt, can } = useOrg();
  const { values: f, setMany } = useUrlFilters(FILTERS);
  const warehouses = useWarehouses({ includeInactive: true });
  const categories = useCategories();
  const available = REPORTS.filter((r) => r.needs.every((p) => can(p)));
  const active = available.find((r) => r.key === f.reporte) ?? available[0];

  const params: Params = {
    from: f.desde || daysAgo(29, fmt.timeZone),
    to: f.hasta || isoDate(new Date(), fmt.timeZone),
    warehouseId: f.deposito,
    categoryId: f.categoria,
    days: [30, 60, 90, 180].includes(Number(f.dias)) ? Number(f.dias) : 60,
  };

  if (!active) {
    return (
      <>
        <PageHeader title="Reportes" />
        <Panel>
          <EmptyState
            icon={<BarChart3 />}
            title="No hay reportes disponibles para tu rol"
            description="Los reportes usan datos de ventas, inventario, compras o finanzas. Pedile a un administrador acceso de lectura al módulo que necesitás."
          />
        </Panel>
      </>
    );
  }

  const rangeText = active.dates ? `${formatDate(params.from, fmt)} al ${formatDate(params.to, fmt)}` : `Al ${formatDate(isoDate(new Date(), fmt.timeZone), fmt)}`;

  return (
    <>
      <PrintHeader title={`Reporte: ${active.label}`} />
      <PageHeader
        title="Reportes"
        description="Indicadores calculados en la base con los datos registrados. Exportá a CSV (se abre en Excel) o imprimí / guardá en PDF."
        actions={
          <Button variant="secondary" icon={<Printer className="size-4" aria-hidden />} onClick={() => window.print()}>
            Imprimir o PDF
          </Button>
        }
      />
      <Tabs
        label="Reportes"
        tabs={available.map((r) => ({ key: r.key, label: r.label }))}
        value={active.key}
        onChange={(key) => setMany({ reporte: key })}
      />
      {(active.dates || active.warehouse || active.category || active.days) && (
        <div className="no-print mb-4">
          <Toolbar>
            {active.dates && <DateRange from={params.from} to={params.to} onChange={(r) => setMany({ desde: r.from, hasta: r.to })} required />}
            {active.warehouse && (
              <FilterSelect label="Depósito" value={f.deposito} onChange={(v) => setMany({ deposito: v })}>
                <option value="">Todos los depósitos</option>
                {warehouses.data?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </FilterSelect>
            )}
            {active.category && (
              <FilterSelect label="Categoría" value={f.categoria} onChange={(v) => setMany({ categoria: v })}>
                <option value="">Todas las categorías</option>
                {categories.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryPath(c.id, categories.data)}
                  </option>
                ))}
              </FilterSelect>
            )}
            {active.days && (
              <FilterSelect label="Sin salidas en" value={String(params.days)} onChange={(v) => setMany({ dias: v })}>
                <option value="30">Últimos 30 días</option>
                <option value="60">Últimos 60 días</option>
                <option value="90">Últimos 90 días</option>
                <option value="180">Últimos 180 días</option>
              </FilterSelect>
            )}
          </Toolbar>
        </div>
      )}
      <p className="print-only mb-4 text-sm">{rangeText}</p>
      {active.key === 'ventas' && <SalesReport p={params} />}
      {active.key === 'productos' && <TopProductsReport p={params} />}
      {active.key === 'rentabilidad' && <ProfitabilityReport p={params} />}
      {active.key === 'valorizacion' && <ValuationReport p={params} />}
      {active.key === 'rotacion' && <RotationReport p={params} />}
      {active.key === 'inmovilizados' && <StaleReport p={params} />}
      {active.key === 'movimientos' && <MovementsReport p={params} />}
      {active.key === 'compras' && <PurchasesReport p={params} />}
      {active.key === 'finanzas' && <FinanceReport p={params} />}
    </>
  );
}

/* --------------------------------------------------------------------------- */

function useReport<T>(name: string, p: unknown, fn: () => Promise<T>) {
  const { orgId } = useOrg();
  return useQuery({ queryKey: ['reports', orgId, name, p], queryFn: fn, placeholderData: (prev) => prev });
}

/** Marco común: estados de carga/error, indicadores, gráfico opcional, tabla y exportación CSV. */
function ReportBody<T>({
  query,
  filename,
  csv,
  children,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; data: T[] | undefined; refetch: () => unknown };
  filename: string;
  csv: CsvColumn<T>[];
  children: (rows: T[], exportButton: ReactNode) => ReactNode;
}) {
  const { can } = useOrg();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (query.isPending) return <LoadingBlock height="h-72" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  const rows = query.data ?? [];
  const exportButton = can('reports.export') ? (
    <Button
      variant="secondary"
      size="sm"
      icon={<Download className="size-4" aria-hidden />}
      loading={busy}
      disabled={rows.length === 0}
      onClick={() => {
        setBusy(true);
        try {
          downloadCsv(filename, rows, csv);
        } catch (e) {
          toast.error(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      Exportar CSV
    </Button>
  ) : null;
  return <div className="space-y-5">{children(rows, exportButton)}</div>;
}

function StatGrid({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 lg:grid-cols-4 [&>*]:bg-white">{children}</div>
    </Panel>
  );
}

function periodLabel(d: string, bucket: 'day' | 'week' | 'month', locale: string) {
  const date = new Date(`${d}T00:00:00Z`);
  if (bucket === 'month') return new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(date);
  const short = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(date);
  return bucket === 'week' ? `Sem. ${short}` : short;
}

/* ------------------------------- Ventas ------------------------------------ */

function SalesReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const bucket = bucketFor(p.from, p.to);
  const q = useReport('sales', { ...p, bucket }, async () =>
    unwrap(
      await supabase.rpc('report_sales_by_period', {
        p_organization_id: orgId,
        p_from: p.from,
        p_to: p.to,
        p_bucket: bucket,
        p_warehouse_id: p.warehouseId || undefined,
      }),
    ),
  );
  type Row = NonNullable<typeof q.data>[number];
  const money = (n: number) => formatMoney(n, fmt);
  return (
    <ReportBody
      query={q}
      filename={`ventas-${p.from}-a-${p.to}`}
      csv={[
        { header: 'Período', value: (r: Row) => r.period },
        { header: 'Pedidos', value: (r) => toNumber(r.orders) },
        { header: 'Ventas netas', value: (r) => toNumber(r.revenue) },
        { header: 'Costo', value: (r) => toNumber(r.cost) },
        { header: 'Margen', value: (r) => toNumber(r.margin) },
      ]}
    >
      {(rows, exportButton) => {
        const revenue = rows.reduce((a, r) => a + toNumber(r.revenue), 0);
        const margin = rows.reduce((a, r) => a + toNumber(r.margin), 0);
        const orders = rows.reduce((a, r) => a + toNumber(r.orders), 0);
        const columns: Column<Row>[] = [
          {
            key: 'period',
            header: 'Período',
            mobile: 'title',
            cell: (r) => {
              const note = periodNote(r.period, bucket, { from: p.from, to: p.to }, isoDate(new Date(), fmt.timeZone));
              return (
                <>
                  {periodLabel(r.period, bucket, fmt.locale)}
                  {note && <span className="ml-1.5 text-xs font-normal text-zinc-500">({note.toLowerCase()})</span>}
                </>
              );
            },
          },
          { key: 'orders', header: 'Pedidos', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.orders, fmt) },
          { key: 'revenue', header: 'Ventas netas', align: 'right', mobile: 'badge', cell: (r) => money(toNumber(r.revenue)) },
          { key: 'cost', header: 'Costo', align: 'right', mobile: 'meta', cell: (r) => money(toNumber(r.cost)) },
          { key: 'margin', header: 'Margen', align: 'right', mobile: 'meta', cell: (r) => money(toNumber(r.margin)) },
        ];
        return (
          <>
            <StatGrid>
              <Stat label="Ventas netas" value={money(revenue)} hint="Sin impuestos" />
              <Stat label="Pedidos entregados" value={formatNumber(orders, fmt)} />
              <Stat label="Ticket promedio" value={orders ? money(revenue / orders) : '—'} />
              <Stat label="Margen bruto" value={money(margin)} hint={revenue > 0 ? `${formatPercent((margin / revenue) * 100, fmt)} de las ventas` : undefined} />
            </StatGrid>
            <Panel>
              <LineChart
                title="Ventas netas y margen"
                description="Pedidos entregados total o parcialmente, por fecha del pedido."
                series={[
                  { key: 'revenue', label: 'Ventas netas' },
                  { key: 'margin', label: 'Margen bruto' },
                ]}
                data={rows.map((r) => ({
                  label: periodLabel(r.period, bucket, fmt.locale),
                  partial: periodNote(r.period, bucket, { from: p.from, to: p.to }, isoDate(new Date(), fmt.timeZone)),
                  values: { revenue: toNumber(r.revenue), margin: toNumber(r.margin) },
                }))}
                formatValue={(n) => formatMoney(n, fmt, true)}
              />
            </Panel>
            <Panel title="Detalle por período" actions={exportButton}>
              <DataTable caption="Ventas por período" rows={rows} columns={columns} rowKey={(r) => r.period} />
            </Panel>
          </>
        );
      }}
    </ReportBody>
  );
}

/* ---------------------------- Más vendidos --------------------------------- */

function TopProductsReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('top', p, async () =>
    unwrap(
      await supabase.rpc('report_top_products', {
        p_organization_id: orgId,
        p_from: p.from,
        p_to: p.to,
        p_limit: 50,
        p_warehouse_id: p.warehouseId || undefined,
        p_category_id: p.categoryId || undefined,
      }),
    ),
  );
  type Row = NonNullable<typeof q.data>[number];
  return (
    <ReportBody
      query={q}
      filename={`mas-vendidos-${p.from}-a-${p.to}`}
      csv={[
        { header: 'SKU', value: (r: Row) => r.sku },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Categoría', value: (r) => r.category_name },
        { header: 'Unidades', value: (r) => toNumber(r.units) },
        { header: 'Ventas netas', value: (r) => toNumber(r.revenue) },
        { header: 'Costo', value: (r) => toNumber(r.cost) },
        { header: 'Margen', value: (r) => toNumber(r.revenue) - toNumber(r.cost) },
      ]}
    >
      {(rows, exportButton) => {
        const maxUnits = Math.max(0, ...rows.map((r) => toNumber(r.units)));
        const columns: Column<Row>[] = [
          { key: 'product', header: 'Producto', mobile: 'title', cell: (r) => r.name },
          { key: 'sku', header: 'SKU', mobile: 'subtitle', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
          { key: 'category', header: 'Categoría', mobile: 'hidden', cell: (r) => r.category_name || '—' },
          {
            key: 'units',
            header: 'Unidades',
            mobile: 'badge',
            className: 'min-w-40',
            cell: (r) => (
              <span className="flex items-center gap-2">
                <InlineMeter value={toNumber(r.units)} max={maxUnits} label={`${formatNumber(r.units, fmt)} unidades`} />
                <span className="num w-14 shrink-0 text-right">{formatNumber(r.units, fmt)}</span>
              </span>
            ),
          },
          { key: 'revenue', header: 'Ventas netas', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.revenue, fmt) },
          { key: 'margin', header: 'Margen', align: 'right', mobile: 'meta', cell: (r) => formatMoney(toNumber(r.revenue) - toNumber(r.cost), fmt) },
        ];
        return (
          <Panel title="Productos con más unidades entregadas" description="Hasta 50 productos, según las entregas registradas en el período." actions={exportButton}>
            <DataTable
              caption="Productos más vendidos"
              rows={rows}
              columns={columns}
              rowKey={(r) => r.product_id}
              rowHref={(r) => `/productos/${r.product_id}`}
              rowLabel={(r) => `Ver producto ${r.name}`}
              empty={<EmptyState title="Sin entregas en el período" description="Probá con otro rango de fechas o depósito." />}
            />
          </Panel>
        );
      }}
    </ReportBody>
  );
}

/* ---------------------------- Rentabilidad --------------------------------- */

function ProfitabilityReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('profit', { from: p.from, to: p.to }, async () =>
    unwrap(await supabase.rpc('report_profitability', { p_organization_id: orgId, p_from: p.from, p_to: p.to })),
  );
  type Row = NonNullable<typeof q.data>[number];
  return (
    <ReportBody
      query={q}
      filename={`rentabilidad-${p.from}-a-${p.to}`}
      csv={[
        { header: 'Ventas netas', value: (r: Row) => toNumber(r.revenue) },
        { header: 'Costo de mercadería vendida', value: (r) => toNumber(r.cost_of_goods) },
        { header: 'Margen bruto', value: (r) => toNumber(r.gross_margin) },
        { header: 'Margen bruto %', value: (r) => (r.gross_margin_pct === null ? '' : toNumber(r.gross_margin_pct)) },
        { header: 'Otros ingresos', value: (r) => toNumber(r.other_income) },
        { header: 'Gastos operativos', value: (r) => toNumber(r.operating_expenses) },
        { header: 'Otros egresos', value: (r) => toNumber(r.other_expenses) },
        { header: 'Resultado', value: (r) => toNumber(r.net_result) },
      ]}
    >
      {(rows, exportButton) => {
        const r = rows[0];
        if (!r) return <EmptyState title="Sin datos para el período" />;
        const lines: Array<{ label: string; value: number; strong?: boolean; sign?: '+' | '−'; hint?: string }> = [
          { label: 'Ventas netas', value: toNumber(r.revenue), hint: 'Pedidos entregados, sin impuestos' },
          { label: 'Costo de la mercadería vendida', value: toNumber(r.cost_of_goods), sign: '−', hint: 'Costo promedio registrado en cada entrega, neto de devoluciones' },
          { label: 'Margen bruto', value: toNumber(r.gross_margin), strong: true, hint: r.gross_margin_pct === null ? undefined : `${formatPercent(toNumber(r.gross_margin_pct), fmt)} de las ventas` },
          { label: 'Otros ingresos', value: toNumber(r.other_income), sign: '+', hint: 'Ingresos de Finanzas no vinculados a pedidos' },
          { label: 'Gastos operativos', value: toNumber(r.operating_expenses), sign: '−', hint: 'Egresos de categorías operativas, sin compras de mercadería' },
          { label: 'Otros egresos', value: toNumber(r.other_expenses), sign: '−', hint: 'Categorías marcadas como no operativas' },
          { label: 'Resultado del período', value: toNumber(r.net_result), strong: true },
        ];
        return (
          <>
            <Panel title="Estado de resultados de gestión" actions={exportButton}>
              <dl className="divide-y divide-line">
                {lines.map((l) => (
                  <div key={l.label} className="flex items-baseline justify-between gap-4 px-4 py-3">
                    <dt className={l.strong ? 'font-semibold' : 'text-sm'}>
                      {l.label}
                      {l.hint && <span className="block text-xs font-normal text-zinc-500">{l.hint}</span>}
                    </dt>
                    <dd className={`num text-right ${l.strong ? 'text-lg font-semibold' : 'text-sm'} ${l.strong && l.value < 0 ? 'text-danger' : ''}`}>
                      {l.sign && <span aria-hidden>{l.sign} </span>}
                      {formatMoney(l.value, fmt)}
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
            <Callout title="Es una estimación de gestión">
              Se calcula con los movimientos registrados en el sistema. No reemplaza los estados contables ni la liquidación de impuestos que prepara tu contador.
            </Callout>
          </>
        );
      }}
    </ReportBody>
  );
}

/* ----------------------------- Valorización -------------------------------- */

const MAX_ROWS = 100;

function ValuationReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('valuation', { w: p.warehouseId, c: p.categoryId }, async () => {
    const { rows } = await fetchAllPages((a, b) =>
      supabase
        .rpc('report_inventory_valuation', {
          p_organization_id: orgId,
          p_warehouse_id: p.warehouseId || undefined,
          p_category_id: p.categoryId || undefined,
        })
        .order('sku')
        .order('warehouse_id')
        .range(a, b),
    );
    return rows.sort((a, b) => toNumber(b.stock_value) - toNumber(a.stock_value));
  });
  type Row = NonNullable<typeof q.data>[number];
  return (
    <ReportBody
      query={q}
      filename={`valorizacion-${isoDate(new Date(), fmt.timeZone)}`}
      csv={[
        { header: 'SKU', value: (r: Row) => r.sku },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Variante', value: (r) => r.variant_name },
        { header: 'Categoría', value: (r) => r.category_name },
        { header: 'Depósito', value: (r) => r.warehouse_name },
        { header: 'Stock', value: (r) => toNumber(r.on_hand) },
        { header: 'Reservado', value: (r) => toNumber(r.reserved) },
        { header: 'Disponible', value: (r) => toNumber(r.available) },
        { header: 'Costo promedio', value: (r) => toNumber(r.avg_cost) },
        { header: 'Valor', value: (r) => toNumber(r.stock_value) },
      ]}
    >
      {(rows, exportButton) => {
        const total = rows.reduce((a, r) => a + toNumber(r.stock_value), 0);
        const units = rows.reduce((a, r) => a + toNumber(r.on_hand), 0);
        const reserved = rows.reduce((a, r) => a + toNumber(r.reserved), 0);
        const columns: Column<Row>[] = [
          { key: 'product', header: 'Producto', mobile: 'title', cell: (r) => (r.variant_name ? `${r.name} · ${r.variant_name}` : r.name) },
          { key: 'sku', header: 'SKU', mobile: 'subtitle', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
          { key: 'warehouse', header: 'Depósito', mobile: 'meta', cell: (r) => r.warehouse_name },
          { key: 'onhand', header: 'Stock', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.on_hand, fmt) },
          { key: 'cost', header: 'Costo prom.', align: 'right', mobile: 'hidden', cell: (r) => formatMoney(r.avg_cost, fmt) },
          { key: 'value', header: 'Valor', align: 'right', mobile: 'badge', cell: (r) => formatMoney(r.stock_value, fmt) },
        ];
        return (
          <>
            <StatGrid>
              <Stat label="Valor del inventario" value={formatMoney(total, fmt)} hint="A costo promedio" />
              <Stat label="Unidades en stock" value={formatNumber(units, fmt)} />
              <Stat label="Unidades reservadas" value={formatNumber(reserved, fmt)} />
              <Stat label="Renglones" value={formatNumber(rows.length, fmt)} hint="Producto por depósito" />
            </StatGrid>
            <Panel
              title="Stock valorizado"
              description={rows.length > MAX_ROWS ? `Se muestran los ${MAX_ROWS} renglones de mayor valor. El CSV incluye los ${rows.length}.` : undefined}
              actions={exportButton}
            >
              <DataTable
                caption="Inventario valorizado"
                rows={rows.slice(0, MAX_ROWS)}
                columns={columns}
                rowKey={(r) => `${r.product_id}:${r.variant_name ?? ''}:${r.warehouse_id}:${r.sku}`}
                empty={<EmptyState title="No hay stock registrado" description="El inventario se carga registrando movimientos de entrada o recepciones de compra." />}
              />
            </Panel>
          </>
        );
      }}
    </ReportBody>
  );
}

/* ------------------------------- Rotación ---------------------------------- */

function RotationReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('rotation', { from: p.from, to: p.to }, async () => {
    const { rows } = await fetchAllPages((a, b) =>
      supabase.rpc('report_inventory_rotation', { p_organization_id: orgId, p_from: p.from, p_to: p.to }).order('product_id').range(a, b),
    );
    return rows.sort((a, b) => toNumber(b.units_sold) - toNumber(a.units_sold));
  });
  type Row = NonNullable<typeof q.data>[number];
  const days = (r: Row) => (r.days_of_stock === null ? 'Sin salidas' : `${formatNumber(r.days_of_stock, fmt, 0)} días`);
  return (
    <ReportBody
      query={q}
      filename={`rotacion-${p.from}-a-${p.to}`}
      csv={[
        { header: 'SKU', value: (r: Row) => r.sku },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Unidades vendidas', value: (r) => toNumber(r.units_sold) },
        { header: 'Stock promedio', value: (r) => toNumber(r.avg_stock) },
        { header: 'Rotación', value: (r) => (r.rotation === null ? '' : toNumber(r.rotation)) },
        { header: 'Días de stock', value: (r) => (r.days_of_stock === null ? '' : toNumber(r.days_of_stock)) },
      ]}
    >
      {(rows, exportButton) => {
        const columns: Column<Row>[] = [
          { key: 'product', header: 'Producto', mobile: 'title', cell: (r) => r.name },
          { key: 'sku', header: 'SKU', mobile: 'subtitle', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
          { key: 'sold', header: 'Vendidas', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.units_sold, fmt) },
          { key: 'avg', header: 'Stock prom.', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.avg_stock, fmt, 1) },
          { key: 'rotation', header: 'Rotación', align: 'right', mobile: 'meta', cell: (r) => (r.rotation === null ? '—' : `${formatNumber(r.rotation, fmt, 2)}×`) },
          { key: 'days', header: 'Cobertura', align: 'right', mobile: 'badge', cell: days },
        ];
        return (
          <Panel
            title="Rotación de inventario"
            description="Rotación = unidades vendidas ÷ stock promedio del período. Cobertura = días que dura el stock actual al ritmo de venta del período."
            actions={exportButton}
          >
            <DataTable
              caption="Rotación por producto"
              rows={rows.slice(0, MAX_ROWS)}
              columns={columns}
              rowKey={(r) => r.product_id}
              rowHref={(r) => `/productos/${r.product_id}`}
              rowLabel={(r) => `Ver producto ${r.name}`}
              empty={<EmptyState title="Sin productos con stock o ventas en el período" />}
            />
          </Panel>
        );
      }}
    </ReportBody>
  );
}

/* ---------------------------- Sin movimiento ------------------------------- */

function StaleReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('stale', { days: p.days }, async () => {
    const { rows } = await fetchAllPages((a, b) =>
      supabase.rpc('report_stale_products', { p_organization_id: orgId, p_days: p.days }).order('product_id').range(a, b),
    );
    return rows.sort((a, b) => toNumber(b.stock_value) - toNumber(a.stock_value));
  });
  type Row = NonNullable<typeof q.data>[number];
  return (
    <ReportBody
      query={q}
      filename={`sin-movimiento-${p.days}-dias`}
      csv={[
        { header: 'SKU', value: (r: Row) => r.sku },
        { header: 'Producto', value: (r) => r.name },
        { header: 'Stock', value: (r) => toNumber(r.on_hand) },
        { header: 'Valor', value: (r) => toNumber(r.stock_value) },
        { header: 'Última salida', value: (r) => r.last_outbound_at?.slice(0, 10) ?? '' },
      ]}
    >
      {(rows, exportButton) => {
        const value = rows.reduce((a, r) => a + toNumber(r.stock_value), 0);
        const columns: Column<Row>[] = [
          { key: 'product', header: 'Producto', mobile: 'title', cell: (r) => r.name },
          { key: 'sku', header: 'SKU', mobile: 'subtitle', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
          { key: 'onhand', header: 'Stock', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.on_hand, fmt) },
          { key: 'value', header: 'Valor inmovilizado', align: 'right', mobile: 'badge', cell: (r) => formatMoney(r.stock_value, fmt) },
          { key: 'last', header: 'Última salida', mobile: 'meta', cell: (r) => (r.last_outbound_at ? formatDate(r.last_outbound_at, fmt) : 'Nunca') },
        ];
        return (
          <>
            <StatGrid>
              <Stat label="Productos sin salidas" value={formatNumber(rows.length, fmt)} hint={`En los últimos ${p.days} días`} tone={rows.length ? 'warn' : 'default'} />
              <Stat label="Valor inmovilizado" value={formatMoney(value, fmt)} hint="A costo promedio" />
            </StatGrid>
            <Panel title="Productos con stock y sin salidas" actions={exportButton}>
              <DataTable
                caption="Productos sin movimiento"
                rows={rows.slice(0, MAX_ROWS)}
                columns={columns}
                rowKey={(r) => r.product_id}
                rowHref={(r) => `/productos/${r.product_id}`}
                rowLabel={(r) => `Ver producto ${r.name}`}
                empty={<EmptyState title="Todos los productos con stock tuvieron salidas" description="No hay mercadería inmovilizada en el período elegido." />}
              />
            </Panel>
          </>
        );
      }}
    </ReportBody>
  );
}

/* ------------------------------ Movimientos -------------------------------- */

function MovementsReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('movements', p, async () =>
    unwrap(
      await supabase.rpc('report_movements_summary', {
        p_organization_id: orgId,
        p_from: p.from,
        p_to: p.to,
        p_warehouse_id: p.warehouseId || undefined,
      }),
    ),
  );
  type Row = NonNullable<typeof q.data>[number];
  const label = (r: Row) => MOVEMENT_TYPES[r.movement_type]?.label ?? r.movement_type;
  return (
    <ReportBody
      query={q}
      filename={`movimientos-${p.from}-a-${p.to}`}
      csv={[
        { header: 'Tipo', value: (r: Row) => label(r) },
        { header: 'Movimientos', value: (r) => toNumber(r.movements) },
        { header: 'Unidades', value: (r) => toNumber(r.units) },
        { header: 'Valor', value: (r) => toNumber(r.value) },
      ]}
    >
      {(rows, exportButton) => {
        const columns: Column<Row>[] = [
          { key: 'type', header: 'Tipo de movimiento', mobile: 'title', cell: label },
          { key: 'count', header: 'Movimientos', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.movements, fmt) },
          { key: 'units', header: 'Unidades', align: 'right', mobile: 'badge', cell: (r) => formatNumber(r.units, fmt) },
          { key: 'value', header: 'Valor a costo', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.value, fmt) },
        ];
        return (
          <Panel title="Resumen de movimientos" description="Entradas en positivo y salidas en negativo, a costo del momento de cada movimiento." actions={exportButton}>
            <DataTable
              caption="Movimientos por tipo"
              rows={rows}
              columns={columns}
              rowKey={(r) => r.movement_type}
              empty={<EmptyState title="Sin movimientos en el período" />}
            />
          </Panel>
        );
      }}
    </ReportBody>
  );
}

/* -------------------------------- Compras ---------------------------------- */

function PurchasesReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('purchases', { from: p.from, to: p.to }, async () => {
    const { rows } = await fetchAllPages((a, b) =>
      supabase.rpc('report_purchases_by_supplier', { p_organization_id: orgId, p_from: p.from, p_to: p.to }).order('supplier_id').range(a, b),
    );
    return rows.sort((a, b) => toNumber(b.total) - toNumber(a.total));
  });
  type Row = NonNullable<typeof q.data>[number];
  return (
    <ReportBody
      query={q}
      filename={`compras-por-proveedor-${p.from}-a-${p.to}`}
      csv={[
        { header: 'Proveedor', value: (r: Row) => r.supplier_name },
        { header: 'Órdenes', value: (r) => toNumber(r.orders) },
        { header: 'Total', value: (r) => toNumber(r.total) },
        { header: 'Pendiente de recibir', value: (r) => toNumber(r.pending_total) },
        { header: 'Demora promedio (días)', value: (r) => (r.avg_lead_days === null ? '' : toNumber(r.avg_lead_days)) },
      ]}
    >
      {(rows, exportButton) => {
        const total = rows.reduce((a, r) => a + toNumber(r.total), 0);
        const pending = rows.reduce((a, r) => a + toNumber(r.pending_total), 0);
        const columns: Column<Row>[] = [
          { key: 'supplier', header: 'Proveedor', mobile: 'title', cell: (r) => r.supplier_name },
          { key: 'orders', header: 'Órdenes', align: 'right', mobile: 'meta', cell: (r) => formatNumber(r.orders, fmt) },
          { key: 'total', header: 'Total', align: 'right', mobile: 'badge', cell: (r) => formatMoney(r.total, fmt) },
          { key: 'pending', header: 'Pendiente', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.pending_total, fmt) },
          { key: 'lead', header: 'Demora prom.', align: 'right', mobile: 'meta', cell: (r) => (r.avg_lead_days === null ? '—' : `${formatNumber(r.avg_lead_days, fmt, 1)} días`) },
        ];
        return (
          <>
            <StatGrid>
              <Stat label="Comprado en el período" value={formatMoney(total, fmt)} hint="Órdenes emitidas" />
              <Stat label="Pendiente de recibir" value={formatMoney(pending, fmt)} />
              <Stat label="Proveedores" value={formatNumber(rows.length, fmt)} />
            </StatGrid>
            <Panel title="Compras por proveedor" description="Demora = días entre la orden y la primera recepción." actions={exportButton}>
              <DataTable
                caption="Compras por proveedor"
                rows={rows}
                columns={columns}
                rowKey={(r) => r.supplier_id}
                rowHref={(r) => `/compras/proveedores/${r.supplier_id}`}
                rowLabel={(r) => `Ver proveedor ${r.supplier_name}`}
                empty={<EmptyState title="Sin órdenes de compra en el período" />}
              />
            </Panel>
          </>
        );
      }}
    </ReportBody>
  );
}

/* -------------------------------- Finanzas --------------------------------- */

function FinanceReport({ p }: { p: Params }) {
  const { orgId, fmt } = useOrg();
  const q = useReport('finance', { from: p.from, to: p.to }, async () =>
    unwrap(await supabase.rpc('report_finance_by_month', { p_organization_id: orgId, p_from: p.from, p_to: p.to })),
  );
  type Row = NonNullable<typeof q.data>[number];
  const month = (d: string) => periodLabel(d, 'month', fmt.locale);
  return (
    <ReportBody
      query={q}
      filename={`finanzas-${p.from}-a-${p.to}`}
      csv={[
        { header: 'Mes', value: (r: Row) => r.period.slice(0, 7) },
        { header: 'Ingresos', value: (r) => toNumber(r.income) },
        { header: 'Egresos', value: (r) => toNumber(r.expense) },
        { header: 'Resultado', value: (r) => toNumber(r.balance) },
      ]}
    >
      {(rows, exportButton) => {
        const income = rows.reduce((a, r) => a + toNumber(r.income), 0);
        const expense = rows.reduce((a, r) => a + toNumber(r.expense), 0);
        const today = isoDate(new Date(), fmt.timeZone);
        const note = (r: Row) => periodNote(r.period, 'month', { from: p.from, to: p.to }, today);
        const columns: Column<Row>[] = [
          {
            key: 'month',
            header: 'Mes',
            mobile: 'title',
            cell: (r) => {
              const n = note(r);
              return (
                <>
                  {month(r.period)}
                  {n && <span className="ml-1.5 text-xs font-normal text-zinc-500">({n.toLowerCase()})</span>}
                </>
              );
            },
          },
          { key: 'income', header: 'Ingresos', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.income, fmt) },
          { key: 'expense', header: 'Egresos', align: 'right', mobile: 'meta', cell: (r) => formatMoney(r.expense, fmt) },
          {
            key: 'balance',
            header: 'Resultado',
            align: 'right',
            mobile: 'badge',
            cell: (r) => <span className={toNumber(r.balance) < 0 ? 'text-danger' : undefined}>{formatMoney(r.balance, fmt)}</span>,
          },
        ];
        return (
          <>
            <StatGrid>
              <Stat label="Ingresos" value={formatMoney(income, fmt)} />
              <Stat label="Egresos" value={formatMoney(expense, fmt)} />
              <Stat label="Resultado" value={formatMoney(income - expense, fmt)} tone={income - expense < 0 ? 'danger' : 'default'} />
            </StatGrid>
            <Panel>
              <ColumnChart
                title="Ingresos y egresos por mes"
                series={[
                  { key: 'income', label: 'Ingresos' },
                  { key: 'expense', label: 'Egresos' },
                ]}
                data={rows.map((r) => ({ label: month(r.period), partial: note(r), values: { income: toNumber(r.income), expense: toNumber(r.expense) } }))}
                formatValue={(n) => formatMoney(n, fmt, true)}
              />
            </Panel>
            <Panel title="Detalle mensual" actions={exportButton}>
              <DataTable caption="Finanzas por mes" rows={rows} columns={columns} rowKey={(r) => r.period} />
            </Panel>
          </>
        );
      }}
    </ReportBody>
  );
}
