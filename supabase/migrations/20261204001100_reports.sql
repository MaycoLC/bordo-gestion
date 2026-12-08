-- =============================================================================
-- 1100 · Reportes, indicadores y búsqueda global
-- Todas son SECURITY INVOKER: el RLS de quien consulta filtra los datos.
-- Las agregaciones se resuelven en la base para no traer filas al navegador.
-- =============================================================================

-- Indicadores de inventario del panel.
create or replace function public.dashboard_inventory(p_organization_id uuid)
returns table (
  active_products bigint,
  units_on_hand numeric,
  units_available numeric,
  inventory_value numeric,
  low_stock_count bigint,
  out_of_stock_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*) filter (where s.status = 'active'),
    coalesce(sum(s.on_hand), 0),
    coalesce(sum(s.available), 0),
    coalesce(sum(s.stock_value), 0),
    count(*) filter (where s.status = 'active' and s.min_stock > 0 and s.on_hand <= s.min_stock and s.on_hand > 0),
    count(*) filter (where s.status = 'active' and s.on_hand <= 0)
  from public.v_product_stock s
  where s.organization_id = p_organization_id;
$$;

-- Indicadores comerciales del período (ventas entregadas y compras).
create or replace function public.dashboard_commercial(p_organization_id uuid, p_days int default 30)
returns table (
  sales_total numeric,
  sales_count bigint,
  sales_prev_total numeric,
  pending_sales_orders bigint,
  open_quotes bigint,
  purchases_total numeric,
  pending_purchase_orders bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select coalesce(sum(total), 0) from public.sales_orders
      where organization_id = p_organization_id and status in ('shipped', 'partially_shipped')
        and order_date > current_date - p_days),
    (select count(*) from public.sales_orders
      where organization_id = p_organization_id and status in ('shipped', 'partially_shipped')
        and order_date > current_date - p_days),
    (select coalesce(sum(total), 0) from public.sales_orders
      where organization_id = p_organization_id and status in ('shipped', 'partially_shipped')
        and order_date > current_date - 2 * p_days and order_date <= current_date - p_days),
    (select count(*) from public.sales_orders
      where organization_id = p_organization_id and status in ('confirmed', 'partially_shipped')),
    (select count(*) from public.sales_orders
      where organization_id = p_organization_id and status = 'quote'),
    (select coalesce(sum(total), 0) from public.purchase_orders
      where organization_id = p_organization_id and status in ('ordered', 'partially_received', 'received')
        and order_date > current_date - p_days),
    (select count(*) from public.purchase_orders
      where organization_id = p_organization_id and status in ('ordered', 'partially_received'));
$$;

-- Ventas por período (día, semana o mes).
create or replace function public.report_sales_by_period(
  p_organization_id uuid,
  p_from date,
  p_to date,
  p_bucket text default 'day',
  p_warehouse_id uuid default null
)
returns table (period date, orders bigint, revenue numeric, cost numeric, margin numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with buckets as (
    select generate_series(
      date_trunc(p_bucket, p_from::timestamp),
      date_trunc(p_bucket, p_to::timestamp),
      ('1 ' || p_bucket)::interval)::date as period
  ),
  sales as (
    select date_trunc(p_bucket, so.order_date::timestamp)::date as period,
           count(*) as orders,
           sum(so.total - so.tax_total) as revenue,
           sum(so.cost_total) as cost
    from public.sales_orders so
    where so.organization_id = p_organization_id
      and so.status in ('shipped', 'partially_shipped')
      and so.order_date between p_from and p_to
      and (p_warehouse_id is null or so.warehouse_id = p_warehouse_id)
    group by 1
  )
  select b.period, coalesce(s.orders, 0), coalesce(s.revenue, 0), coalesce(s.cost, 0),
         coalesce(s.revenue, 0) - coalesce(s.cost, 0)
  from buckets b left join sales s on s.period = b.period
  where p_bucket in ('day', 'week', 'month')
  order by b.period;
$$;

-- Productos de mayor movimiento (unidades entregadas).
create or replace function public.report_top_products(
  p_organization_id uuid,
  p_from date,
  p_to date,
  p_limit int default 10,
  p_warehouse_id uuid default null,
  p_category_id uuid default null
)
returns table (product_id uuid, sku text, name text, category_name text, units numeric, revenue numeric, cost numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, p.sku, p.name, c.name,
         sum(-m.quantity) as units,
         sum(-m.quantity * coalesce(soi.unit_price * (1 - soi.discount_pct / 100), 0)) as revenue,
         sum(-m.quantity * m.unit_cost) as cost
  from public.inventory_movements m
  join public.product_variants v on v.id = m.variant_id
  join public.products p on p.id = v.product_id
  left join public.product_categories c on c.id = p.category_id
  left join public.sales_order_items soi on soi.sales_order_id = m.reference_id and soi.variant_id = m.variant_id
  where m.organization_id = p_organization_id
    and m.movement_type = 'sale_shipment'
    and m.occurred_at >= p_from and m.occurred_at < p_to + 1
    and (p_warehouse_id is null or m.warehouse_id = p_warehouse_id)
    and (p_category_id is null or p.category_id = p_category_id)
  group by p.id, p.sku, p.name, c.name
  order by units desc
  limit least(greatest(p_limit, 1), 100);
$$;

-- Productos con stock y sin salidas en N días.
create or replace function public.report_stale_products(p_organization_id uuid, p_days int default 60)
returns table (product_id uuid, sku text, name text, on_hand numeric, stock_value numeric, last_outbound_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.product_id, s.sku, s.name, s.on_hand, s.stock_value,
         (select max(m.occurred_at) from public.inventory_movements m
            join public.product_variants v on v.id = m.variant_id
           where v.product_id = s.product_id and m.quantity < 0
             and m.movement_type in ('sale_shipment', 'manual_out', 'transfer_out')) as last_outbound_at
  from public.v_product_stock s
  where s.organization_id = p_organization_id and s.on_hand > 0
    and not exists (
      select 1 from public.inventory_movements m
      join public.product_variants v on v.id = m.variant_id
      where v.product_id = s.product_id and m.quantity < 0
        and m.movement_type in ('sale_shipment', 'manual_out')
        and m.occurred_at > now() - make_interval(days => p_days))
  order by s.stock_value desc;
$$;

-- Valorización del inventario por producto y depósito.
create or replace function public.report_inventory_valuation(
  p_organization_id uuid,
  p_warehouse_id uuid default null,
  p_category_id uuid default null
)
returns table (
  product_id uuid, sku text, name text, variant_name text, category_name text,
  warehouse_id uuid, warehouse_name text,
  on_hand numeric, reserved numeric, available numeric, avg_cost numeric, stock_value numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id, v.sku, p.name, v.name, c.name, w.id, w.name,
         b.on_hand, b.reserved, b.available, b.avg_cost, greatest(b.on_hand, 0) * b.avg_cost
  from public.inventory_balances b
  join public.product_variants v on v.id = b.variant_id
  join public.products p on p.id = v.product_id
  join public.warehouses w on w.id = b.warehouse_id
  left join public.product_categories c on c.id = p.category_id
  where b.organization_id = p_organization_id
    and (p_warehouse_id is null or b.warehouse_id = p_warehouse_id)
    and (p_category_id is null or p.category_id = p_category_id)
    and (b.on_hand <> 0 or b.reserved <> 0 or b.in_transit <> 0)
  order by greatest(b.on_hand, 0) * b.avg_cost desc;
$$;

-- Rotación: unidades vendidas / stock promedio del período.
-- Stock al inicio = stock actual − movimientos posteriores al inicio.
create or replace function public.report_inventory_rotation(p_organization_id uuid, p_from date, p_to date)
returns table (product_id uuid, sku text, name text, units_sold numeric, avg_stock numeric, rotation numeric, days_of_stock numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with base as (
    select s.product_id, s.sku, s.name, s.on_hand as current_stock,
           coalesce((select sum(m.quantity) from public.inventory_movements m
              join public.product_variants v on v.id = m.variant_id
             where v.product_id = s.product_id and m.occurred_at >= p_from), 0) as since_from,
           coalesce((select sum(m.quantity) from public.inventory_movements m
              join public.product_variants v on v.id = m.variant_id
             where v.product_id = s.product_id and m.occurred_at >= p_to + 1), 0) as since_to,
           coalesce((select sum(-m.quantity) from public.inventory_movements m
              join public.product_variants v on v.id = m.variant_id
             where v.product_id = s.product_id and m.movement_type = 'sale_shipment'
               and m.occurred_at >= p_from and m.occurred_at < p_to + 1), 0) as sold
    from public.v_product_stock s
    where s.organization_id = p_organization_id
  )
  select product_id, sku, name, sold,
         round(((current_stock - since_from) + (current_stock - since_to)) / 2, 2) as avg_stock,
         case when ((current_stock - since_from) + (current_stock - since_to)) / 2 > 0
              then round(sold / (((current_stock - since_from) + (current_stock - since_to)) / 2), 2) end,
         case when sold > 0
              then round((current_stock - since_to) / (sold / greatest(p_to - p_from + 1, 1)), 1) end
  from base
  where sold > 0 or current_stock > 0
  order by sold desc;
$$;

-- Compras por proveedor.
create or replace function public.report_purchases_by_supplier(p_organization_id uuid, p_from date, p_to date)
returns table (supplier_id uuid, supplier_name text, orders bigint, total numeric, pending_total numeric, avg_lead_days numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.id, s.name,
         count(po.id),
         coalesce(sum(po.total), 0),
         coalesce(sum(po.total) filter (where po.status in ('ordered', 'partially_received')), 0),
         round(avg(extract(epoch from (r.first_receipt - po.ordered_at)) / 86400)::numeric, 1)
  from public.suppliers s
  join public.purchase_orders po on po.supplier_id = s.id
  left join lateral (
    select min(pr.received_at) as first_receipt from public.purchase_receipts pr where pr.purchase_order_id = po.id
  ) r on true
  where s.organization_id = p_organization_id
    and po.status <> 'cancelled'
    and po.order_date between p_from and p_to
  group by s.id, s.name
  order by 4 desc;
$$;

-- Resumen de movimientos por tipo.
create or replace function public.report_movements_summary(
  p_organization_id uuid, p_from date, p_to date, p_warehouse_id uuid default null
)
returns table (movement_type public.movement_type, movements bigint, units numeric, value numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.movement_type, count(*), sum(m.quantity), sum(m.quantity * m.unit_cost)
  from public.inventory_movements m
  where m.organization_id = p_organization_id
    and m.occurred_at >= p_from and m.occurred_at < p_to + 1
    and (p_warehouse_id is null or m.warehouse_id = p_warehouse_id)
  group by m.movement_type
  order by 2 desc;
$$;

-- Rentabilidad del período: ventas netas, costo de lo vendido y gastos.
create or replace function public.report_profitability(p_organization_id uuid, p_from date, p_to date)
returns table (
  revenue numeric, cost_of_goods numeric, gross_margin numeric, gross_margin_pct numeric,
  other_income numeric, operating_expenses numeric, other_expenses numeric, net_result numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with s as (
    select coalesce(sum(so.total - so.tax_total), 0) as revenue
    from public.sales_orders so
    where so.organization_id = p_organization_id and so.status in ('shipped', 'partially_shipped')
      and so.order_date between p_from and p_to
  ),
  c as (
    select coalesce(sum(-m.quantity * m.unit_cost), 0) as cogs
    from public.inventory_movements m
    where m.organization_id = p_organization_id and m.movement_type in ('sale_shipment', 'customer_return')
      and m.occurred_at >= p_from and m.occurred_at < p_to + 1
  ),
  f as (
    select
      coalesce(sum(t.amount) filter (where t.kind = 'income' and c2.name <> 'Ventas'), 0) as other_income,
      coalesce(sum(t.amount) filter (where t.kind = 'expense' and c2.is_operating and c2.name <> 'Compras de mercadería'), 0) as opex,
      coalesce(sum(t.amount) filter (where t.kind = 'expense' and not c2.is_operating), 0) as other_exp
    from public.finance_transactions t
    join public.finance_categories c2 on c2.id = t.category_id
    where t.organization_id = p_organization_id and t.deleted_at is null
      and t.occurred_on between p_from and p_to
  )
  select s.revenue, c.cogs, s.revenue - c.cogs,
         case when s.revenue > 0 then round((s.revenue - c.cogs) / s.revenue * 100, 1) end,
         f.other_income, f.opex, f.other_exp,
         s.revenue - c.cogs + f.other_income - f.opex - f.other_exp
  from s, c, f;
$$;

-- Resumen financiero mensual.
create or replace function public.report_finance_by_month(p_organization_id uuid, p_from date, p_to date)
returns table (period date, income numeric, expense numeric, balance numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with months as (
    select generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), '1 month')::date as period
  ),
  t as (
    select date_trunc('month', occurred_on::timestamp)::date as period,
           sum(amount) filter (where kind = 'income') as income,
           sum(amount) filter (where kind = 'expense') as expense
    from public.finance_transactions
    where organization_id = p_organization_id and deleted_at is null and occurred_on between p_from and p_to
    group by 1
  )
  select m.period, coalesce(t.income, 0), coalesce(t.expense, 0), coalesce(t.income, 0) - coalesce(t.expense, 0)
  from months m left join t on t.period = m.period
  order by m.period;
$$;

-- Evolución diaria del stock total (unidades y valor estimado a costo actual).
create or replace function public.report_stock_evolution(p_organization_id uuid, p_days int default 30)
returns table (day date, units numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  with days as (
    select generate_series(current_date - (least(greatest(p_days, 1), 365) - 1), current_date, '1 day')::date as day
  ),
  current_total as (
    select coalesce(sum(on_hand), 0) as total from public.inventory_balances where organization_id = p_organization_id
  ),
  daily as (
    select (m.occurred_at at time zone 'UTC')::date as day, sum(m.quantity) as delta
    from public.inventory_movements m
    where m.organization_id = p_organization_id
      and m.occurred_at >= current_date - least(greatest(p_days, 1), 365)
    group by 1
  )
  select d.day,
         (select total from current_total)
           - coalesce((select sum(x.delta) from daily x where x.day > d.day), 0)
  from days d
  order by d.day;
$$;

-- Búsqueda global (barra superior). Cada fuente respeta su propio RLS.
create or replace function public.search_global(p_organization_id uuid, p_query text, p_limit int default 5)
returns table (entity text, id uuid, title text, subtitle text, link text)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (select '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pattern)
  (select 'product', p.id, p.name, p.sku || coalesce(' · ' || p.barcode, ''), '/productos/' || p.id
     from public.products p, q
    where p.organization_id = p_organization_id and p.deleted_at is null
      and (p.name ilike q.pattern or p.sku ilike q.pattern or p.barcode = btrim(p_query))
    order by p.name limit p_limit)
  union all
  (select 'customer', c.id, c.name, coalesce(c.city, ''), '/clientes/' || c.id
     from public.customers c, q
    where c.organization_id = p_organization_id and c.deleted_at is null and c.name ilike q.pattern
    order by c.name limit p_limit)
  union all
  (select 'supplier', s.id, s.name, coalesce(s.city, ''), '/compras/proveedores/' || s.id
     from public.suppliers s, q
    where s.organization_id = p_organization_id and s.deleted_at is null and s.name ilike q.pattern
    order by s.name limit p_limit)
  union all
  (select 'sales_order', so.id, so.number, so.status::text, '/ventas/pedidos/' || so.id
     from public.sales_orders so, q
    where so.organization_id = p_organization_id and so.number ilike q.pattern
    order by so.created_at desc limit p_limit)
  union all
  (select 'purchase_order', po.id, po.number, po.status::text, '/compras/ordenes/' || po.id
     from public.purchase_orders po, q
    where po.organization_id = p_organization_id and po.number ilike q.pattern
    order by po.created_at desc limit p_limit);
$$;
