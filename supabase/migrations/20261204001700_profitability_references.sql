-- =============================================================================
-- Rentabilidad: los cobros de pedidos y los pagos de órdenes de compra ya
-- están reflejados en ingresos por ventas y en el costo de la mercadería
-- vendida. Se excluyen por su referencia (además de por categoría) para no
-- contarlos dos veces aunque se renombren las categorías.
-- =============================================================================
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
      coalesce(sum(t.amount) filter (
        where t.kind = 'income' and c2.name <> 'Ventas' and t.reference_type is distinct from 'sales_order'), 0) as other_income,
      coalesce(sum(t.amount) filter (
        where t.kind = 'expense' and c2.is_operating and c2.name <> 'Compras de mercadería'
          and t.reference_type is distinct from 'purchase_order'), 0) as opex,
      coalesce(sum(t.amount) filter (
        where t.kind = 'expense' and not c2.is_operating and t.reference_type is distinct from 'purchase_order'), 0) as other_exp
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
