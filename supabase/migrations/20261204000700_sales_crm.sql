-- =============================================================================
-- 0700 · Clientes (CRM), presupuestos, pedidos, entregas y devoluciones
-- Los comprobantes son INTERNOS: no son facturas fiscales.
-- =============================================================================

create table public.customers (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  kind             public.party_kind not null default 'company',
  name             text not null check (char_length(btrim(name)) between 2 and 160),
  legal_name       text check (char_length(legal_name) <= 200),
  tax_id           text check (char_length(tax_id) <= 30),
  email            text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  phone            text check (char_length(phone) <= 40),
  address          text check (char_length(address) <= 200),
  city             text check (char_length(city) <= 100),
  province         text check (char_length(province) <= 100),
  status           public.customer_status not null default 'active',
  segment          text check (char_length(segment) <= 60),
  credit_limit     numeric(14,2) check (credit_limit >= 0),
  notes            text check (char_length(notes) <= 2000),
  assigned_to      uuid references auth.users (id) on delete set null,
  anonymized_at    timestamptz,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create index customers_org_name_idx on public.customers (organization_id, lower(name)) where deleted_at is null;
create index customers_name_trgm_idx on public.customers using gin (name extensions.gin_trgm_ops);
create index customers_segment_idx on public.customers (organization_id, segment) where deleted_at is null;
create trigger customers_updated_at before update on public.customers
  for each row execute function private.set_updated_at();
create trigger customers_org_guard before update on public.customers
  for each row execute function private.guard_org_immutable();
create trigger customers_audit after insert or update on public.customers
  for each row execute function private.audit_row();

create table public.customer_contacts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  customer_id      uuid not null,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  role             text check (char_length(role) <= 80),
  email            text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  phone            text check (char_length(phone) <= 40),
  is_primary       boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete cascade
);
create index customer_contacts_customer_idx on public.customer_contacts (customer_id);
create trigger customer_contacts_updated_at before update on public.customer_contacts
  for each row execute function private.set_updated_at();

-- Historial y seguimiento comercial (notas, llamadas, reuniones, tareas)
create table public.customer_interactions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  customer_id      uuid not null,
  kind             public.interaction_kind not null default 'note',
  subject          text not null check (char_length(btrim(subject)) between 2 and 160),
  body             text check (char_length(body) <= 4000),
  due_at           timestamptz,
  completed_at     timestamptz,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id) on delete cascade
);
create index customer_interactions_customer_idx on public.customer_interactions (customer_id, created_at desc);
create index customer_interactions_due_idx on public.customer_interactions (organization_id, due_at)
  where completed_at is null and due_at is not null;
create trigger customer_interactions_updated_at before update on public.customer_interactions
  for each row execute function private.set_updated_at();

create table public.sales_orders (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  number           text,
  customer_id      uuid not null,
  warehouse_id     uuid not null,
  status           public.sales_order_status not null default 'quote',
  order_date       date not null default current_date,
  valid_until      date,
  currency         char(3) not null default 'ARS',
  subtotal         numeric(14,2) not null default 0,
  discount_total   numeric(14,2) not null default 0,
  tax_total        numeric(14,2) not null default 0,
  total            numeric(14,2) not null default 0,
  cost_total       numeric(14,2) not null default 0,
  notes            text check (char_length(notes) <= 2000),
  exchange_of      uuid,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  confirmed_at     timestamptz,
  shipped_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, customer_id) references public.customers (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  foreign key (organization_id, exchange_of) references public.sales_orders (organization_id, id)
);
create index sales_orders_org_status_idx on public.sales_orders (organization_id, status, order_date desc);
create index sales_orders_customer_idx on public.sales_orders (customer_id, order_date desc);
create trigger sales_orders_number before insert on public.sales_orders
  for each row execute function private.assign_document_number('sales_order', 'PV');
create trigger sales_orders_updated_at before update on public.sales_orders
  for each row execute function private.set_updated_at();
create trigger sales_orders_audit after insert or update on public.sales_orders
  for each row execute function private.audit_row();

create table public.sales_order_items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null,
  sales_order_id    uuid not null,
  variant_id        uuid not null,
  description       text check (char_length(description) <= 300),
  quantity          numeric(14,3) not null check (quantity > 0),
  quantity_shipped  numeric(14,3) not null default 0 check (quantity_shipped >= 0),
  quantity_returned numeric(14,3) not null default 0 check (quantity_returned >= 0),
  unit_price        numeric(14,2) not null check (unit_price >= 0),
  discount_pct      numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  tax_rate          numeric(5,2) not null default 21 check (tax_rate between 0 and 100),
  unit_cost         numeric(14,4) not null default 0,
  line_total        numeric(14,2) generated always as
                      (round(quantity * unit_price * (1 - discount_pct / 100), 2)) stored,
  created_at        timestamptz not null default now(),
  foreign key (organization_id, sales_order_id) references public.sales_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  check (quantity_shipped <= quantity),
  check (quantity_returned <= quantity_shipped)
);
create index sales_order_items_order_idx on public.sales_order_items (sales_order_id);
create index sales_order_items_variant_idx on public.sales_order_items (variant_id);

create table public.sales_returns (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  number           text,
  sales_order_id   uuid not null,
  warehouse_id     uuid not null,
  reason           text not null check (char_length(btrim(reason)) between 3 and 500),
  is_exchange      boolean not null default false,
  exchange_order_id uuid,
  idempotency_key  text not null check (char_length(idempotency_key) between 8 and 120),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, sales_order_id) references public.sales_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id)
);
create trigger sales_returns_number before insert on public.sales_returns
  for each row execute function private.assign_document_number('sales_return', 'DV');

create table public.sales_return_items (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null,
  return_id            uuid not null,
  sales_order_item_id  uuid not null references public.sales_order_items (id) on delete cascade,
  variant_id           uuid not null,
  quantity             numeric(14,3) not null check (quantity > 0),
  restock              boolean not null default true,
  foreign key (organization_id, return_id) references public.sales_returns (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

-- Totales del pedido
create or replace function private.recalc_sales_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_so uuid := coalesce(new.sales_order_id, old.sales_order_id);
begin
  update public.sales_orders so
     set subtotal = t.gross,
         discount_total = t.gross - t.net,
         tax_total = t.tax,
         total = t.net + t.tax,
         cost_total = t.cost
    from (
      select coalesce(sum(round(i.quantity * i.unit_price, 2)), 0) as gross,
             coalesce(sum(i.line_total), 0) as net,
             coalesce(sum(round(i.line_total * i.tax_rate / 100, 2)), 0) as tax,
             coalesce(sum(round(i.quantity * i.unit_cost, 2)), 0) as cost
      from public.sales_order_items i where i.sales_order_id = v_so
    ) t
   where so.id = v_so;
  return null;
end;
$$;
create trigger sales_order_items_totals after insert or update or delete on public.sales_order_items
  for each row execute function private.recalc_sales_order();

-- Precio y costo por defecto al cargar un ítem
create or replace function private.sales_item_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(v.cost_price, p.cost_price),
           coalesce(new.unit_price, v.sale_price, p.sale_price),
           coalesce(new.description, p.name || case when v.is_default then '' else ' · ' || v.name end)
      into new.unit_cost, new.unit_price, new.description
    from public.product_variants v join public.products p on p.id = v.product_id
    where v.id = new.variant_id;
  end if;
  return new;
end;
$$;
create trigger sales_order_items_defaults before insert on public.sales_order_items
  for each row execute function private.sales_item_defaults();

create or replace function private.guard_sales_order_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.sales_order_status;
begin
  if current_setting('app.doc_write', true) = 'on' or current_setting('app.purge_org', true) = 'on' then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'sales_orders' then
    if old.status <> 'quote' then
      perform private.fail('locked_document', 'El pedido ya fue confirmado: no se puede editar.');
    end if;
    if new.status is distinct from old.status then
      perform private.fail('use_rpc', 'Usá las acciones del pedido para cambiar su estado.');
    end if;
    return new;
  end if;
  select status into v_status from public.sales_orders
  where id = coalesce(new.sales_order_id, old.sales_order_id);
  if v_status <> 'quote' then
    perform private.fail('locked_document', 'El pedido ya fue confirmado: no se pueden cambiar sus ítems.');
  end if;
  if tg_op = 'UPDATE' and (new.quantity_shipped is distinct from old.quantity_shipped
                           or new.quantity_returned is distinct from old.quantity_returned
                           or new.unit_cost is distinct from old.unit_cost) then
    perform private.fail('use_rpc', 'Entregas y devoluciones se registran con sus acciones.');
  end if;
  return coalesce(new, old);
end;
$$;
create trigger sales_orders_edit_guard before update on public.sales_orders
  for each row execute function private.guard_sales_order_edit();
create trigger sales_order_items_edit_guard before insert or update or delete on public.sales_order_items
  for each row execute function private.guard_sales_order_edit();

-- RLS
select private.create_tenant_policies('customers', 'customers.read', 'customers.write');
create trigger customers_soft_delete_guard before update on public.customers
  for each row execute function private.guard_soft_delete('customers.write');
select private.create_tenant_policies('customer_contacts', 'customers.read', 'customers.write', true);
select private.create_tenant_policies('customer_interactions', 'customers.read', 'customers.write', true);

alter table public.sales_orders enable row level security;
create policy sales_orders_select on public.sales_orders for select to authenticated
  using (organization_id in (select private.orgs_with_permission('sales.read'))
         and warehouse_id in (select private.accessible_warehouses()));
create policy sales_orders_insert on public.sales_orders for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('sales.write'))
              and warehouse_id in (select private.accessible_warehouses())
              and status = 'quote');
create policy sales_orders_update on public.sales_orders for update to authenticated
  using (organization_id in (select private.orgs_with_permission('sales.write'))
         and warehouse_id in (select private.accessible_warehouses()))
  with check (organization_id in (select private.orgs_with_permission('sales.write'))
              and warehouse_id in (select private.accessible_warehouses()));
create policy sales_orders_delete on public.sales_orders for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('sales.write')) and status = 'quote');

alter table public.sales_order_items enable row level security;
create policy sales_order_items_select on public.sales_order_items for select to authenticated
  using (sales_order_id in (select id from public.sales_orders));
create policy sales_order_items_insert on public.sales_order_items for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('sales.write'))
              and sales_order_id in (select id from public.sales_orders));
create policy sales_order_items_update on public.sales_order_items for update to authenticated
  using (organization_id in (select private.orgs_with_permission('sales.write'))
         and sales_order_id in (select id from public.sales_orders))
  with check (organization_id in (select private.orgs_with_permission('sales.write')));
create policy sales_order_items_delete on public.sales_order_items for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('sales.write'))
         and sales_order_id in (select id from public.sales_orders));

alter table public.sales_returns enable row level security;
create policy sales_returns_select on public.sales_returns for select to authenticated
  using (sales_order_id in (select id from public.sales_orders));
alter table public.sales_return_items enable row level security;
create policy sales_return_items_select on public.sales_return_items for select to authenticated
  using (return_id in (select id from public.sales_returns));

-- -----------------------------------------------------------------------------
-- RPC de ventas
-- -----------------------------------------------------------------------------
create or replace function public.confirm_sales_order(p_sales_order_id uuid)
returns public.sales_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_so public.sales_orders;
  v_item record;
begin
  select * into v_so from public.sales_orders where id = p_sales_order_id for update;
  if not found then
    perform private.fail('not_found', 'El pedido no existe.');
  end if;
  perform private.require_permission(v_so.organization_id, 'sales.write');
  perform private.require_warehouse(v_so.warehouse_id);
  if v_so.status <> 'quote' then
    perform private.fail('invalid_status', 'Solo se confirman presupuestos.');
  end if;
  if not exists (select 1 from public.sales_order_items where sales_order_id = v_so.id) then
    perform private.fail('items_required', 'Agregá al menos un producto.');
  end if;

  -- Reserva por variante (agrupada) en orden estable para evitar bloqueos cruzados.
  for v_item in
    select variant_id, sum(quantity) as quantity
    from public.sales_order_items where sales_order_id = v_so.id
    group by variant_id order by variant_id
  loop
    perform private.adjust_allocation(v_so.organization_id, v_item.variant_id, v_so.warehouse_id,
      'reserved', v_item.quantity, true);
  end loop;

  perform set_config('app.doc_write', 'on', true);
  update public.sales_orders set status = 'confirmed', confirmed_at = now()
   where id = v_so.id returning * into v_so;
  perform set_config('app.doc_write', 'off', true);

  perform private.notify(v_so.organization_id, 'pending_order', 'info',
    'Pedido a preparar: ' || v_so.number,
    'El pedido fue confirmado y tiene stock reservado para entregar.',
    '/ventas/pedidos/' || v_so.id, 'inventory.move', null, 'sales_order', v_so.id,
    'pending_order:' || v_so.id);
  return v_so;
end;
$$;

create or replace function public.ship_sales_order(
  p_sales_order_id uuid,
  p_idempotency_key text,
  p_items jsonb default null   -- [{ "item_id", "quantity" }]; null = entregar todo lo pendiente
)
returns public.sales_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_so public.sales_orders;
  v_item public.sales_order_items;
  v_qty numeric;
  v_pending numeric;
  v_movement public.inventory_movements;
  v_any boolean := false;
begin
  select * into v_so from public.sales_orders where id = p_sales_order_id for update;
  if not found then
    perform private.fail('not_found', 'El pedido no existe.');
  end if;
  perform private.require_permission(v_so.organization_id, 'sales.write');
  perform private.require_warehouse(v_so.warehouse_id);
  if v_so.status not in ('confirmed', 'partially_shipped') then
    perform private.fail('invalid_status', 'Solo se entregan pedidos confirmados.');
  end if;

  for v_item in
    select * from public.sales_order_items where sales_order_id = v_so.id order by variant_id
  loop
    v_pending := v_item.quantity - v_item.quantity_shipped;
    v_qty := v_pending;
    if p_items is not null then
      select coalesce((e ->> 'quantity')::numeric, 0) into v_qty
      from jsonb_array_elements(p_items) e where (e ->> 'item_id')::uuid = v_item.id;
      v_qty := coalesce(v_qty, 0);
    end if;
    continue when v_qty = 0;
    if v_qty < 0 or v_qty > v_pending then
      perform private.fail('over_shipment', format(
        'No se puede entregar más de lo pendiente (%s).', trim(to_char(v_pending, 'FM999999999990.###'))));
    end if;

    perform private.adjust_allocation(v_so.organization_id, v_item.variant_id, v_so.warehouse_id,
      'reserved', -v_qty, false);
    v_movement := private.post_movement(v_so.organization_id, v_item.variant_id, v_so.warehouse_id,
      'sale_shipment', -v_qty, null, null, null, null,
      'Entrega de ' || v_so.number, 'sales_order', v_so.id,
      p_idempotency_key || ':' || v_item.id);

    perform set_config('app.doc_write', 'on', true);
    update public.sales_order_items
       set quantity_shipped = quantity_shipped + v_qty,
           unit_cost = v_movement.unit_cost
     where id = v_item.id;
    perform set_config('app.doc_write', 'off', true);
    v_any := true;
  end loop;

  if not v_any then
    perform private.fail('items_required', 'Indicá al menos una cantidad a entregar.');
  end if;

  perform set_config('app.doc_write', 'on', true);
  update public.sales_orders
     set status = case when exists (
                    select 1 from public.sales_order_items i
                    where i.sales_order_id = v_so.id and i.quantity_shipped < i.quantity)
                  then 'partially_shipped'::public.sales_order_status
                  else 'shipped'::public.sales_order_status end,
         shipped_at = now()
   where id = v_so.id
   returning * into v_so;
  perform set_config('app.doc_write', 'off', true);

  if v_so.status = 'shipped' then
    perform private.resolve_notification(v_so.organization_id, 'pending_order:' || v_so.id);
  end if;
  return v_so;
end;
$$;

create or replace function public.cancel_sales_order(p_sales_order_id uuid)
returns public.sales_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_so public.sales_orders;
  v_item record;
begin
  select * into v_so from public.sales_orders where id = p_sales_order_id for update;
  if not found then
    perform private.fail('not_found', 'El pedido no existe.');
  end if;
  perform private.require_permission(v_so.organization_id, 'sales.write');
  perform private.require_warehouse(v_so.warehouse_id);
  if v_so.status not in ('quote', 'confirmed') then
    perform private.fail('invalid_status', 'Solo se cancelan presupuestos o pedidos sin entregas.');
  end if;
  if v_so.status = 'confirmed' then
    for v_item in
      select variant_id, sum(quantity) as quantity from public.sales_order_items
      where sales_order_id = v_so.id group by variant_id order by variant_id
    loop
      perform private.adjust_allocation(v_so.organization_id, v_item.variant_id, v_so.warehouse_id,
        'reserved', -v_item.quantity, false);
    end loop;
  end if;
  perform set_config('app.doc_write', 'on', true);
  update public.sales_orders set status = 'cancelled' where id = v_so.id returning * into v_so;
  perform set_config('app.doc_write', 'off', true);
  perform private.resolve_notification(v_so.organization_id, 'pending_order:' || v_so.id);
  return v_so;
end;
$$;

-- Devolución (y cambio): reingresa stock de lo marcado para reponer y,
-- si es un cambio, genera un presupuesto nuevo con los mismos productos.
create or replace function public.create_sales_return(
  p_sales_order_id uuid,
  p_items jsonb,               -- [{ "item_id", "quantity", "restock": bool }]
  p_reason text,
  p_idempotency_key text,
  p_is_exchange boolean default false,
  p_warehouse_id uuid default null
)
returns public.sales_returns
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_so public.sales_orders;
  v_return public.sales_returns;
  v_line record;
  v_item public.sales_order_items;
  v_wh uuid;
  v_exchange public.sales_orders;
begin
  select * into v_so from public.sales_orders where id = p_sales_order_id for update;
  if not found then
    perform private.fail('not_found', 'El pedido no existe.');
  end if;
  perform private.require_permission(v_so.organization_id, 'sales.return');
  v_wh := coalesce(p_warehouse_id, v_so.warehouse_id);
  perform private.require_warehouse(v_wh);

  select * into v_return from public.sales_returns
  where organization_id = v_so.organization_id and idempotency_key = p_idempotency_key;
  if found then
    return v_return;
  end if;

  if v_so.status not in ('partially_shipped', 'shipped') then
    perform private.fail('invalid_status', 'Solo se registran devoluciones de pedidos entregados.');
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    perform private.fail('reason_required', 'Indicá el motivo de la devolución.');
  end if;

  insert into public.sales_returns (organization_id, sales_order_id, warehouse_id, reason, is_exchange, idempotency_key)
  values (v_so.organization_id, v_so.id, v_wh, btrim(p_reason), coalesce(p_is_exchange, false), p_idempotency_key)
  returning * into v_return;

  for v_line in
    select (e ->> 'item_id')::uuid as item_id,
           (e ->> 'quantity')::numeric as quantity,
           coalesce((e ->> 'restock')::boolean, true) as restock
    from jsonb_array_elements(p_items) e
  loop
    continue when coalesce(v_line.quantity, 0) = 0;
    select * into v_item from public.sales_order_items
    where id = v_line.item_id and sales_order_id = v_so.id for update;
    if not found then
      perform private.fail('item_not_found', 'Un ítem no pertenece a este pedido.');
    end if;
    if v_line.quantity < 0 or v_line.quantity > v_item.quantity_shipped - v_item.quantity_returned then
      perform private.fail('over_return', 'No se puede devolver más de lo entregado.');
    end if;

    insert into public.sales_return_items (organization_id, return_id, sales_order_item_id, variant_id, quantity, restock)
    values (v_so.organization_id, v_return.id, v_item.id, v_item.variant_id, v_line.quantity, v_line.restock);

    if v_line.restock then
      perform private.post_movement(v_so.organization_id, v_item.variant_id, v_wh,
        'customer_return', v_line.quantity, v_item.unit_cost, null, null, null,
        'Devolución ' || v_return.number || ' de ' || v_so.number, 'sales_return', v_return.id,
        'return:' || v_return.id || ':' || v_item.id);
    end if;

    perform set_config('app.doc_write', 'on', true);
    update public.sales_order_items set quantity_returned = quantity_returned + v_line.quantity
     where id = v_item.id;
    perform set_config('app.doc_write', 'off', true);
  end loop;

  if not exists (select 1 from public.sales_return_items where return_id = v_return.id) then
    perform private.fail('items_required', 'Indicá al menos una cantidad a devolver.');
  end if;

  if coalesce(p_is_exchange, false) then
    insert into public.sales_orders (organization_id, customer_id, warehouse_id, currency, notes, exchange_of)
    values (v_so.organization_id, v_so.customer_id, v_wh, v_so.currency,
            'Cambio por devolución ' || v_return.number, v_so.id)
    returning * into v_exchange;
    insert into public.sales_order_items (organization_id, sales_order_id, variant_id, quantity, unit_price, discount_pct, tax_rate)
    select v_so.organization_id, v_exchange.id, ri.variant_id, ri.quantity, soi.unit_price, soi.discount_pct, soi.tax_rate
    from public.sales_return_items ri
    join public.sales_order_items soi on soi.id = ri.sales_order_item_id
    where ri.return_id = v_return.id;
    update public.sales_returns set exchange_order_id = v_exchange.id where id = v_return.id
    returning * into v_return;
  end if;

  perform private.audit_event(v_so.organization_id, 'sales_return', v_return.id::text,
    'Devolución ' || v_return.number || ' del pedido ' || v_so.number);
  return v_return;
end;
$$;
