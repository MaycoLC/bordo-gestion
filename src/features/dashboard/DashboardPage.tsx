import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, PackagePlus, ShoppingCart, Truck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/errors';
import { daysAgo, formatDate, formatMoney, formatNumber, formatPercent, isoDate, toNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { periodNote } from '@/lib/periods';
import { useOrg } from '@/features/org/OrgProvider';
import { SALES_STATUS } from '@/features/shared/labels';
import { PageHeader, Panel, Stat } from '@/components/ui/layout';
import { ButtonLink } from '@/components/ui/Button';
import { Badge, EmptyState, ErrorState, LoadingBlock, Skeleton } from '@/components/ui/feedback';
import { FilterSelect } from '@/components/ui/Toolbar';
import { ColumnChart, LineChart } from '@/components/charts/charts';

const PERIODS = [7, 30, 90] as const;

export default function DashboardPage() {
  const { org, orgId, fmt, can } = useOrg();
  const [params, setParams] = useSearchParams();
  const days = PERIODS.includes(Number(params.get('dias')) as 7) ? Number(params.get('dias')) : 30;
  const from = daysAgo(days - 1, fmt.timeZone);
  const to = isoDate(new Date(), fmt.timeZone);

  const showSales = can('sales.read');
  const showInventory = can('inventory.read');
  const showPurchases = can('purchases.read');

  const commercial = useQuery({
    queryKey: ['dash-commercial', orgId, days],
    enabled: showSales || showPurchases,
    queryFn: async () => unwrap(await supabase.rpc('dashboard_commercial', { p_organization_id: orgId, p_days: days }))[0],
  });
  const inventory = useQuery({
    queryKey: ['dash-inventory', orgId],
    enabled: showInventory,
    queryFn: async () => unwrap(await supabase.rpc('dashboard_inventory', { p_organization_id: orgId }))[0],
  });
  const salesSeries = useQuery({
    queryKey: ['dash-sales-series', orgId, from, to],
    enabled: showSales,
    queryFn: async () =>
      unwrap(
        await supabase.rpc('report_sales_by_period', {
          p_organization_id: orgId,
          p_from: from,
          p_to: to,
          p_bucket: days > 31 ? 'week' : 'day',
        }),
      ),
  });
  const stockSeries = useQuery({
    queryKey: ['dash-stock-series', orgId, days],
    enabled: showInventory,
    queryFn: async () => unwrap(await supabase.rpc('report_stock_evolution', { p_organization_id: orgId, p_days: days })),
  });
  const topProducts = useQuery({
    queryKey: ['dash-top', orgId, from, to],
    enabled: showSales,
    queryFn: async () => unwrap(await supabase.rpc('report_top_products', { p_organization_id: orgId, p_from: from, p_to: to, p_limit: 6 })),
  });
  const lowStock = useQuery({
    queryKey: ['dash-low-stock', orgId],
    enabled: showInventory,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('v_product_stock')
          .select('product_id, name, sku, on_hand, min_stock, unit_code')
          .eq('organization_id', orgId)
          .eq('is_low_stock', true)
          .eq('status', 'active')
          .order('on_hand', { ascending: true })
          .limit(6),
      ),
  });
  const pendingOrders = useQuery({
    queryKey: ['dash-pending-orders', orgId],
    enabled: showSales,
    queryFn: async () =>
      unwrap(
        await supabase
          .from('sales_orders')
          .select('id, number, status, total, order_date, customers(name)')
          .eq('organization_id', orgId)
          .in('status', ['confirmed', 'partially_shipped'])
          .order('order_date', { ascending: true })
          .limit(6),
      ),
  });

  const kpiCount = (showSales ? 2 : 0) + (showInventory ? 2 : 0) + (showPurchases && !showSales ? 1 : 0);
  const c = commercial.data;
  const inv = inventory.data;
  // En puntos porcentuales (27,6 = 27,6 %), la unidad que espera formatPercent.
  const salesChange =
    c && toNumber(c.sales_prev_total) > 0
      ? ((toNumber(c.sales_total) - toNumber(c.sales_prev_total)) / toNumber(c.sales_prev_total)) * 100
      : null;
  const shortDate = (d: string) => new Intl.DateTimeFormat(fmt.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

  return (
    <>
      <PageHeader
        title="Panel"
        description={`Resumen de ${org?.name ?? 'la organización'} de los últimos ${days} días.`}
        actions={
          <>
            <FilterSelect
              label="Período del panel"
              value={String(days)}
              onChange={(v) =>
                setParams(
                  (p) => {
                    const n = new URLSearchParams(p);
                    if (v === '30') n.delete('dias');
                    else n.set('dias', v);
                    return n;
                  },
                  { replace: true },
                )
              }
            >
              {PERIODS.map((p) => (
                <option key={p} value={p}>
                  Últimos {p} días
                </option>
              ))}
            </FilterSelect>
            {can('inventory.move') && (
              <ButtonLink to="/inventario/movimientos/nuevo" icon={<PackagePlus className="size-4" aria-hidden />}>
                Registrar movimiento
              </ButtonLink>
            )}
            {can('sales.write') && (
              <ButtonLink to="/ventas/pedidos/nuevo" variant="primary" icon={<ShoppingCart className="size-4" aria-hidden />}>
                Nuevo pedido
              </ButtonLink>
            )}
          </>
        }
      />

      {!showSales && !showInventory && !showPurchases && (
        <EmptyState
          title="Tu rol no incluye indicadores"
          description="Usá el menú para ir a las secciones disponibles. Si necesitás ver ventas o stock, pedíselo a un administrador."
        />
      )}

      {(showSales || showInventory || showPurchases) && (
        <section
          aria-label="Indicadores"
          className={cn(
            'grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-panel)] border border-line bg-line sm:grid-cols-2 sm:[&>*:last-child:nth-child(odd)]:col-span-2',
            kpiCount >= 3 && 'lg:grid-cols-4 lg:[&>*:last-child:nth-child(odd)]:col-span-1',
            kpiCount === 3 && 'lg:grid-cols-3',
          )}
        >
          {showSales && (
            <KpiSlot loading={commercial.isPending} error={commercial.isError}>
              <Stat
                label="Ventas entregadas"
                icon={<ShoppingCart />}
                value={formatMoney(c?.sales_total, fmt, true)}
                hint={
                  salesChange === null ? (
                    `${formatNumber(c?.sales_count, fmt)} pedidos · sin período anterior para comparar`
                  ) : (
                    <span className={cn('inline-flex items-center gap-0.5', salesChange >= 0 ? 'text-ok' : 'text-danger')}>
                      {salesChange >= 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
                      {formatPercent(Math.abs(salesChange), fmt)} {salesChange >= 0 ? 'más' : 'menos'} que los {days} días anteriores
                    </span>
                  )
                }
              />
            </KpiSlot>
          )}
          {showSales && (
            <KpiSlot loading={commercial.isPending} error={commercial.isError}>
              <Stat
                label="Pedidos por entregar"
                icon={<Truck />}
                value={formatNumber(c?.pending_sales_orders, fmt)}
                hint={`${formatNumber(c?.open_quotes, fmt)} presupuestos abiertos`}
                tone={toNumber(c?.pending_sales_orders) > 0 ? 'warn' : 'default'}
              />
            </KpiSlot>
          )}
          {showInventory && (
            <KpiSlot loading={inventory.isPending} error={inventory.isError}>
              <Stat
                label="Valor del inventario"
                icon={<Boxes />}
                value={formatMoney(inv?.inventory_value, fmt, true)}
                hint={`${formatNumber(inv?.units_on_hand, fmt)} unidades en ${formatNumber(inv?.active_products, fmt)} productos activos`}
              />
            </KpiSlot>
          )}
          {showInventory && (
            <KpiSlot loading={inventory.isPending} error={inventory.isError}>
              <Stat
                label="Alertas de stock"
                icon={<AlertTriangle />}
                value={formatNumber(toNumber(inv?.low_stock_count) + toNumber(inv?.out_of_stock_count), fmt)}
                hint={`${formatNumber(inv?.out_of_stock_count, fmt)} sin stock · ${formatNumber(inv?.low_stock_count, fmt)} bajo mínimo`}
                tone={toNumber(inv?.out_of_stock_count) > 0 ? 'danger' : toNumber(inv?.low_stock_count) > 0 ? 'warn' : 'default'}
              />
            </KpiSlot>
          )}
          {showPurchases && !showSales && (
            <KpiSlot loading={commercial.isPending} error={commercial.isError}>
              <Stat
                label="Compras del período"
                icon={<Truck />}
                value={formatMoney(c?.purchases_total, fmt, true)}
                hint={`${formatNumber(c?.pending_purchase_orders, fmt)} órdenes por recibir`}
              />
            </KpiSlot>
          )}
        </section>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        {showSales && (
          <Panel bodyClassName="p-4">
            {salesSeries.isPending ? (
              <LoadingBlock height="h-64" />
            ) : salesSeries.isError ? (
              <ErrorState message="No se pudieron cargar las ventas." onRetry={() => void salesSeries.refetch()} />
            ) : (
              <LineChart
                title={days > 31 ? 'Ventas netas por semana' : 'Ventas netas por día'}
                description="Pedidos entregados, sin impuestos."
                series={[{ key: 'revenue', label: 'Ventas netas' }]}
                data={salesSeries.data.map((r) => ({
                  label: shortDate(r.period),
                  partial: periodNote(r.period, days > 31 ? 'week' : 'day', { from, to }, to),
                  values: { revenue: toNumber(r.revenue) },
                }))}
                formatValue={(n) => formatMoney(n, fmt, true)}
              />
            )}
          </Panel>
        )}
        {showInventory && (
          <Panel bodyClassName="p-4">
            {stockSeries.isPending ? (
              <LoadingBlock height="h-64" />
            ) : stockSeries.isError ? (
              <ErrorState message="No se pudo cargar la evolución del stock." onRetry={() => void stockSeries.refetch()} />
            ) : (
              <LineChart
                title="Unidades en stock"
                description="Total de unidades en los depósitos a los que tenés acceso, al cierre de cada día."
                series={[{ key: 'units', label: 'Unidades' }]}
                data={stockSeries.data.map((r) => ({ label: shortDate(r.day), values: { units: toNumber(r.units) } }))}
                formatValue={(n) => formatNumber(n, fmt, 0)}
              />
            )}
          </Panel>
        )}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {showSales && (
          <Panel className="xl:col-span-1" bodyClassName="p-4">
            {topProducts.isPending ? (
              <LoadingBlock height="h-64" />
            ) : topProducts.isError ? (
              <ErrorState message="No se pudieron cargar los productos más vendidos." onRetry={() => void topProducts.refetch()} />
            ) : topProducts.data.length === 0 ? (
              <EmptyState title="Sin ventas entregadas en el período" className="py-10" />
            ) : (
              <ColumnChart
                title="Más vendidos"
                description="Unidades entregadas en el período."
                series={[{ key: 'units', label: 'Unidades' }]}
                data={topProducts.data.map((p) => ({ label: p.sku, name: p.name, values: { units: toNumber(p.units) } }))}
                formatValue={(n) => formatNumber(n, fmt, 0)}
                categoryLabel="Producto"
              />
            )}
          </Panel>
        )}

        {showInventory && (
          <Panel title="Stock bajo el mínimo" actions={<Link to="/inventario?alerta=bajo" className="inline-flex min-h-6 items-center text-sm font-medium text-wine hover:underline" aria-label="Ver todos los productos bajo el mínimo">Ver todo</Link>}>
            {lowStock.isPending ? (
              <LoadingBlock height="h-40" />
            ) : lowStock.isError ? (
              <ErrorState message="No se pudo cargar." onRetry={() => void lowStock.refetch()} />
            ) : lowStock.data.length === 0 ? (
              <EmptyState title="Ningún producto bajo el mínimo" className="py-8" />
            ) : (
              <ul className="divide-y divide-line">
                {lowStock.data.map((p) => (
                  <li key={p.product_id} className="relative flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-50">
                    <span className="min-w-0 flex-1">
                      <Link to={`/productos/${p.product_id}`} className="stretched-link block truncate text-sm font-medium text-ink">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-zinc-500">{p.sku}</span>
                    </span>
                    <span className="num text-right text-sm">
                      <span className={toNumber(p.on_hand) <= 0 ? 'font-semibold text-danger' : 'font-semibold text-warn'}>{formatNumber(p.on_hand, fmt)}</span>
                      <span className="block text-xs text-zinc-500">mín. {formatNumber(p.min_stock, fmt)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        {showSales && (
          <Panel title="Pedidos por entregar" actions={<Link to="/ventas/pedidos?estado=confirmed" className="inline-flex min-h-6 items-center text-sm font-medium text-wine hover:underline" aria-label="Ver todos los pedidos por entregar">Ver todo</Link>}>
            {pendingOrders.isPending ? (
              <LoadingBlock height="h-40" />
            ) : pendingOrders.isError ? (
              <ErrorState message="No se pudo cargar." onRetry={() => void pendingOrders.refetch()} />
            ) : pendingOrders.data.length === 0 ? (
              <EmptyState title="No hay pedidos pendientes de entrega" className="py-8" />
            ) : (
              <ul className="divide-y divide-line">
                {pendingOrders.data.map((o) => (
                  <li key={o.id} className="relative flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-50">
                    <span className="min-w-0 flex-1">
                      <Link to={`/ventas/pedidos/${o.id}`} className="stretched-link block truncate text-sm font-medium text-ink">
                        {o.number} · {o.customers?.name}
                      </Link>
                      <span className="block text-xs text-zinc-500">{formatDate(o.order_date, fmt)}</span>
                    </span>
                    <span className="text-right">
                      <span className="num block text-sm font-medium">{formatMoney(o.total, fmt)}</span>
                      <Badge tone={SALES_STATUS[o.status].tone}>{SALES_STATUS[o.status].label}</Badge>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}

function KpiSlot({ loading, error, children }: { loading: boolean; error: boolean; children: ReactNode }) {
  if (loading) {
    return (
      <div className="space-y-2 bg-white p-4" aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-3 w-40" />
      </div>
    );
  }
  if (error) return <p className="bg-white p-4 text-sm text-danger">No se pudo cargar este indicador.</p>;
  return <div className="bg-white">{children}</div>;
}
