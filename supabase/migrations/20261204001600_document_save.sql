-- =============================================================================
-- Guardado atómico de órdenes de compra y pedidos de venta.
--
-- La cabecera y los renglones se guardan en una sola transacción: si un
-- renglón falla, no queda una orden a medio cargar. Las funciones son
-- SECURITY INVOKER: RLS, los permisos por columna y los triggers de edición
-- (solo borradores/presupuestos) siguen aplicando igual que en una escritura
-- directa.
--
-- Además se limitan las columnas que el rol authenticated puede escribir en
-- estas tablas: estados, aprobaciones, cantidades recibidas/entregadas y
-- costos solo cambian a través de las funciones de cada flujo.
-- =============================================================================

revoke insert, update on public.purchase_orders from authenticated;
grant insert (organization_id, supplier_id, warehouse_id, status, order_date, expected_date, currency, notes)
  on public.purchase_orders to authenticated;
grant update (supplier_id, warehouse_id, status, order_date, expected_date, currency, notes)
  on public.purchase_orders to authenticated;

revoke insert, update on public.purchase_order_items from authenticated;
grant insert (organization_id, purchase_order_id, variant_id, description, quantity, unit_cost, tax_rate)
  on public.purchase_order_items to authenticated;
grant update (description, quantity, unit_cost, tax_rate) on public.purchase_order_items to authenticated;

revoke insert, update on public.sales_orders from authenticated;
grant insert (organization_id, customer_id, warehouse_id, status, order_date, valid_until, currency, notes)
  on public.sales_orders to authenticated;
grant update (customer_id, warehouse_id, order_date, valid_until, currency, notes) on public.sales_orders to authenticated;

revoke insert, update on public.sales_order_items from authenticated;
grant insert (organization_id, sales_order_id, variant_id, description, quantity, unit_price, discount_pct, tax_rate)
  on public.sales_order_items to authenticated;
grant update (description, quantity, unit_price, discount_pct, tax_rate) on public.sales_order_items to authenticated;

-- -----------------------------------------------------------------------------
-- Compras
-- -----------------------------------------------------------------------------
create or replace function public.save_purchase_order(
  p_organization_id uuid,
  p_header jsonb,   -- { supplier_id, warehouse_id, status?, order_date?, expected_date?, notes? }
  p_items jsonb,    -- [{ id?, variant_id, quantity, unit_cost?, tax_rate?, description? }]
  p_purchase_order_id uuid default null
)
returns public.purchase_orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
  v_status public.purchase_order_status;
  v_keep uuid[];
  v_line jsonb;
  v_qty numeric;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail('items_required', 'Agregá al menos un producto.');
  end if;
  v_status := coalesce(nullif(p_header ->> 'status', ''), 'draft')::public.purchase_order_status;
  if v_status not in ('quote_requested', 'draft') then
    perform private.fail('invalid_status', 'Una orden se guarda como borrador o cotización; se emite con su acción.');
  end if;

  if p_purchase_order_id is null then
    insert into public.purchase_orders (
      organization_id, supplier_id, warehouse_id, status, order_date, expected_date, currency, notes)
    values (
      p_organization_id,
      (p_header ->> 'supplier_id')::uuid,
      (p_header ->> 'warehouse_id')::uuid,
      v_status,
      coalesce(nullif(p_header ->> 'order_date', '')::date, current_date),
      nullif(p_header ->> 'expected_date', '')::date,
      coalesce((select o.currency from public.organizations o where o.id = p_organization_id), 'ARS'),
      nullif(btrim(p_header ->> 'notes'), ''))
    returning * into v_po;
  else
    update public.purchase_orders
       set supplier_id = (p_header ->> 'supplier_id')::uuid,
           warehouse_id = (p_header ->> 'warehouse_id')::uuid,
           status = v_status,
           order_date = coalesce(nullif(p_header ->> 'order_date', '')::date, order_date),
           expected_date = nullif(p_header ->> 'expected_date', '')::date,
           notes = nullif(btrim(p_header ->> 'notes'), '')
     where id = p_purchase_order_id and organization_id = p_organization_id
    returning * into v_po;
    if not found then
      perform private.fail('not_found', 'La orden de compra no existe o no tenés acceso.');
    end if;
  end if;

  select coalesce(array_agg((e ->> 'id')::uuid), '{}') into v_keep
  from jsonb_array_elements(p_items) e
  where nullif(e ->> 'id', '') is not null;
  delete from public.purchase_order_items where purchase_order_id = v_po.id and not (id = any (v_keep));

  for v_line in select e from jsonb_array_elements(p_items) e loop
    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    if v_qty is null or v_qty <= 0 then
      perform private.fail('invalid_quantity', 'La cantidad de cada renglón debe ser mayor a cero.');
    end if;
    if nullif(v_line ->> 'id', '') is not null then
      update public.purchase_order_items
         set quantity = v_qty,
             unit_cost = coalesce(nullif(v_line ->> 'unit_cost', '')::numeric, unit_cost),
             tax_rate = coalesce(nullif(v_line ->> 'tax_rate', '')::numeric, tax_rate),
             description = coalesce(nullif(btrim(v_line ->> 'description'), ''), description)
       where id = (v_line ->> 'id')::uuid and purchase_order_id = v_po.id;
      if not found then
        perform private.fail('item_not_found', 'Un renglón no pertenece a esta orden.');
      end if;
    else
      insert into public.purchase_order_items (
        organization_id, purchase_order_id, variant_id, description, quantity, unit_cost, tax_rate)
      select v_po.organization_id, v_po.id, v.id, nullif(btrim(v_line ->> 'description'), ''), v_qty,
             coalesce(nullif(v_line ->> 'unit_cost', '')::numeric, v.cost_price, p.cost_price, 0),
             coalesce(nullif(v_line ->> 'tax_rate', '')::numeric, p.tax_rate)
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = (v_line ->> 'variant_id')::uuid and v.organization_id = v_po.organization_id;
      if not found then
        perform private.fail('variant_not_found', 'Uno de los productos no existe en esta organización.');
      end if;
    end if;
  end loop;

  select * into v_po from public.purchase_orders where id = v_po.id;
  return v_po;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ventas
-- -----------------------------------------------------------------------------
create or replace function public.save_sales_order(
  p_organization_id uuid,
  p_header jsonb,   -- { customer_id, warehouse_id, order_date?, valid_until?, notes? }
  p_items jsonb,    -- [{ id?, variant_id, quantity, unit_price?, discount_pct?, tax_rate?, description? }]
  p_sales_order_id uuid default null
)
returns public.sales_orders
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_so public.sales_orders;
  v_keep uuid[];
  v_line jsonb;
  v_qty numeric;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail('items_required', 'Agregá al menos un producto.');
  end if;

  if p_sales_order_id is null then
    insert into public.sales_orders (
      organization_id, customer_id, warehouse_id, status, order_date, valid_until, currency, notes)
    values (
      p_organization_id,
      (p_header ->> 'customer_id')::uuid,
      (p_header ->> 'warehouse_id')::uuid,
      'quote',
      coalesce(nullif(p_header ->> 'order_date', '')::date, current_date),
      nullif(p_header ->> 'valid_until', '')::date,
      coalesce((select o.currency from public.organizations o where o.id = p_organization_id), 'ARS'),
      nullif(btrim(p_header ->> 'notes'), ''))
    returning * into v_so;
  else
    update public.sales_orders
       set customer_id = (p_header ->> 'customer_id')::uuid,
           warehouse_id = (p_header ->> 'warehouse_id')::uuid,
           order_date = coalesce(nullif(p_header ->> 'order_date', '')::date, order_date),
           valid_until = nullif(p_header ->> 'valid_until', '')::date,
           notes = nullif(btrim(p_header ->> 'notes'), '')
     where id = p_sales_order_id and organization_id = p_organization_id
    returning * into v_so;
    if not found then
      perform private.fail('not_found', 'El pedido no existe o no tenés acceso.');
    end if;
  end if;

  select coalesce(array_agg((e ->> 'id')::uuid), '{}') into v_keep
  from jsonb_array_elements(p_items) e
  where nullif(e ->> 'id', '') is not null;
  delete from public.sales_order_items where sales_order_id = v_so.id and not (id = any (v_keep));

  for v_line in select e from jsonb_array_elements(p_items) e loop
    v_qty := nullif(v_line ->> 'quantity', '')::numeric;
    if v_qty is null or v_qty <= 0 then
      perform private.fail('invalid_quantity', 'La cantidad de cada renglón debe ser mayor a cero.');
    end if;
    if nullif(v_line ->> 'id', '') is not null then
      update public.sales_order_items
         set quantity = v_qty,
             unit_price = coalesce(nullif(v_line ->> 'unit_price', '')::numeric, unit_price),
             discount_pct = coalesce(nullif(v_line ->> 'discount_pct', '')::numeric, discount_pct),
             tax_rate = coalesce(nullif(v_line ->> 'tax_rate', '')::numeric, tax_rate),
             description = coalesce(nullif(btrim(v_line ->> 'description'), ''), description)
       where id = (v_line ->> 'id')::uuid and sales_order_id = v_so.id;
      if not found then
        perform private.fail('item_not_found', 'Un renglón no pertenece a este pedido.');
      end if;
    else
      -- Precio, costo y descripción por defecto los completa private.sales_item_defaults().
      insert into public.sales_order_items (
        organization_id, sales_order_id, variant_id, description, quantity, unit_price, discount_pct, tax_rate)
      select v_so.organization_id, v_so.id, v.id, nullif(btrim(v_line ->> 'description'), ''), v_qty,
             nullif(v_line ->> 'unit_price', '')::numeric,
             coalesce(nullif(v_line ->> 'discount_pct', '')::numeric, 0),
             coalesce(nullif(v_line ->> 'tax_rate', '')::numeric, p.tax_rate)
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = (v_line ->> 'variant_id')::uuid and v.organization_id = v_so.organization_id;
      if not found then
        perform private.fail('variant_not_found', 'Uno de los productos no existe en esta organización.');
      end if;
    end if;
  end loop;

  select * into v_so from public.sales_orders where id = v_so.id;
  return v_so;
end;
$$;

revoke execute on function public.save_purchase_order(uuid, jsonb, jsonb, uuid) from public, anon;
revoke execute on function public.save_sales_order(uuid, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.save_purchase_order(uuid, jsonb, jsonb, uuid) to authenticated;
grant execute on function public.save_sales_order(uuid, jsonb, jsonb, uuid) to authenticated;
