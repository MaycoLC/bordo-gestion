-- =============================================================================
-- 0600 · Proveedores y compras
-- =============================================================================

create table public.suppliers (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 2 and 160),
  legal_name       text check (char_length(legal_name) <= 200),
  tax_id           text check (char_length(tax_id) <= 30),
  email            text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  phone            text check (char_length(phone) <= 40),
  contact_name     text check (char_length(contact_name) <= 120),
  address          text check (char_length(address) <= 200),
  city             text check (char_length(city) <= 100),
  payment_terms    text check (char_length(payment_terms) <= 120),
  lead_time_days   int check (lead_time_days between 0 and 365),
  notes            text check (char_length(notes) <= 2000),
  is_active        boolean not null default true,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create index suppliers_org_name_idx on public.suppliers (organization_id, lower(name)) where deleted_at is null;
create index suppliers_name_trgm_idx on public.suppliers using gin (name extensions.gin_trgm_ops);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function private.set_updated_at();
create trigger suppliers_org_guard before update on public.suppliers
  for each row execute function private.guard_org_immutable();
create trigger suppliers_audit after insert or update on public.suppliers
  for each row execute function private.audit_row();

-- Productos que provee cada proveedor (costo y plazo de reposición)
create table public.supplier_products (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  supplier_id      uuid not null,
  variant_id       uuid not null,
  supplier_sku     text check (char_length(supplier_sku) <= 60),
  cost_price       numeric(14,4) check (cost_price >= 0),
  lead_time_days   int check (lead_time_days between 0 and 365),
  is_preferred     boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (supplier_id, variant_id),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade
);
create index supplier_products_variant_idx on public.supplier_products (variant_id);
create trigger supplier_products_updated_at before update on public.supplier_products
  for each row execute function private.set_updated_at();

create table public.purchase_orders (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  number           text,
  supplier_id      uuid not null,
  warehouse_id     uuid not null,
  status           public.purchase_order_status not null default 'draft',
  order_date       date not null default current_date,
  expected_date    date,
  currency         char(3) not null default 'ARS',
  subtotal         numeric(14,2) not null default 0,
  tax_total        numeric(14,2) not null default 0,
  total            numeric(14,2) not null default 0,
  notes            text check (char_length(notes) <= 2000),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  approved_by      uuid references auth.users (id) on delete set null,
  ordered_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, supplier_id) references public.suppliers (organization_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id),
  check (expected_date is null or expected_date >= order_date)
);
create index purchase_orders_org_status_idx on public.purchase_orders (organization_id, status, order_date desc);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create trigger purchase_orders_number before insert on public.purchase_orders
  for each row execute function private.assign_document_number('purchase_order', 'OC');
create trigger purchase_orders_updated_at before update on public.purchase_orders
  for each row execute function private.set_updated_at();
create trigger purchase_orders_audit after insert or update on public.purchase_orders
  for each row execute function private.audit_row();

create table public.purchase_order_items (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null,
  purchase_order_id  uuid not null,
  variant_id         uuid not null,
  description        text check (char_length(description) <= 300),
  quantity           numeric(14,3) not null check (quantity > 0),
  quantity_received  numeric(14,3) not null default 0 check (quantity_received >= 0),
  unit_cost          numeric(14,4) not null default 0 check (unit_cost >= 0),
  tax_rate           numeric(5,2) not null default 21 check (tax_rate between 0 and 100),
  line_total         numeric(14,2) generated always as (round(quantity * unit_cost, 2)) stored,
  created_at         timestamptz not null default now(),
  foreign key (organization_id, purchase_order_id) references public.purchase_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id),
  check (quantity_received <= quantity)
);
create index purchase_order_items_po_idx on public.purchase_order_items (purchase_order_id);
create index purchase_order_items_variant_idx on public.purchase_order_items (variant_id);

create table public.purchase_receipts (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete cascade,
  number             text,
  purchase_order_id  uuid not null,
  warehouse_id       uuid not null,
  supplier_document  text check (char_length(supplier_document) <= 60),
  notes              text check (char_length(notes) <= 1000),
  idempotency_key    text not null check (char_length(idempotency_key) between 8 and 120),
  received_by        uuid default auth.uid() references auth.users (id) on delete set null,
  received_at        timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, purchase_order_id) references public.purchase_orders (organization_id, id) on delete cascade,
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id)
);
create trigger purchase_receipts_number before insert on public.purchase_receipts
  for each row execute function private.assign_document_number('purchase_receipt', 'RM');

create table public.purchase_receipt_items (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid not null,
  receipt_id              uuid not null,
  purchase_order_item_id  uuid not null references public.purchase_order_items (id) on delete cascade,
  variant_id              uuid not null,
  quantity                numeric(14,3) not null check (quantity > 0),
  unit_cost               numeric(14,4) not null check (unit_cost >= 0),
  lot_code                text,
  expires_at              date,
  foreign key (organization_id, receipt_id) references public.purchase_receipts (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

-- Totales de la orden: se recalculan al cambiar los ítems.
create or replace function private.recalc_purchase_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po uuid := coalesce(new.purchase_order_id, old.purchase_order_id);
begin
  update public.purchase_orders po
     set subtotal = t.subtotal, tax_total = t.tax_total, total = t.subtotal + t.tax_total
    from (
      select coalesce(sum(i.line_total), 0) as subtotal,
             coalesce(sum(round(i.line_total * i.tax_rate / 100, 2)), 0) as tax_total
      from public.purchase_order_items i where i.purchase_order_id = v_po
    ) t
   where po.id = v_po;
  return null;
end;
$$;
create trigger purchase_order_items_totals after insert or update or delete on public.purchase_order_items
  for each row execute function private.recalc_purchase_order();

-- Solo se editan ítems y cabecera mientras la orden no fue emitida.
create or replace function private.guard_purchase_order_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.purchase_order_status;
begin
  if current_setting('app.doc_write', true) = 'on' or current_setting('app.purge_org', true) = 'on' then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'purchase_orders' then
    if old.status not in ('quote_requested', 'draft') then
      perform private.fail('locked_document', 'La orden ya fue emitida: no se puede editar.');
    end if;
    if new.status is distinct from old.status and new.status not in ('quote_requested', 'draft') then
      perform private.fail('use_rpc', 'Usá las acciones de la orden para cambiar su estado.');
    end if;
    return new;
  end if;
  select status into v_status from public.purchase_orders
  where id = coalesce(new.purchase_order_id, old.purchase_order_id);
  if v_status not in ('quote_requested', 'draft') then
    perform private.fail('locked_document', 'La orden ya fue emitida: no se pueden cambiar sus ítems.');
  end if;
  if tg_op = 'UPDATE' and new.quantity_received is distinct from old.quantity_received then
    perform private.fail('use_rpc', 'Las cantidades recibidas se registran con una recepción.');
  end if;
  return coalesce(new, old);
end;
$$;
create trigger purchase_orders_edit_guard before update on public.purchase_orders
  for each row execute function private.guard_purchase_order_edit();
create trigger purchase_order_items_edit_guard before insert or update or delete on public.purchase_order_items
  for each row execute function private.guard_purchase_order_edit();

-- RLS
alter table public.suppliers enable row level security;
select private.create_tenant_policies('suppliers', 'suppliers.read', 'suppliers.write');
create trigger suppliers_soft_delete_guard before update on public.suppliers
  for each row execute function private.guard_soft_delete('suppliers.write');

select private.create_tenant_policies('supplier_products', 'suppliers.read', 'suppliers.write', true);

alter table public.purchase_orders enable row level security;
create policy purchase_orders_select on public.purchase_orders for select to authenticated
  using (organization_id in (select private.orgs_with_permission('purchases.read'))
         and warehouse_id in (select private.accessible_warehouses()));
create policy purchase_orders_insert on public.purchase_orders for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('purchases.write'))
              and warehouse_id in (select private.accessible_warehouses())
              and status in ('quote_requested', 'draft'));
create policy purchase_orders_update on public.purchase_orders for update to authenticated
  using (organization_id in (select private.orgs_with_permission('purchases.write'))
         and warehouse_id in (select private.accessible_warehouses()))
  with check (organization_id in (select private.orgs_with_permission('purchases.write'))
              and warehouse_id in (select private.accessible_warehouses()));
create policy purchase_orders_delete on public.purchase_orders for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('purchases.write'))
         and status in ('quote_requested', 'draft'));

alter table public.purchase_order_items enable row level security;
create policy purchase_order_items_select on public.purchase_order_items for select to authenticated
  using (purchase_order_id in (select id from public.purchase_orders));
create policy purchase_order_items_insert on public.purchase_order_items for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('purchases.write'))
              and purchase_order_id in (select id from public.purchase_orders));
create policy purchase_order_items_update on public.purchase_order_items for update to authenticated
  using (organization_id in (select private.orgs_with_permission('purchases.write'))
         and purchase_order_id in (select id from public.purchase_orders))
  with check (organization_id in (select private.orgs_with_permission('purchases.write')));
create policy purchase_order_items_delete on public.purchase_order_items for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('purchases.write'))
         and purchase_order_id in (select id from public.purchase_orders));

alter table public.purchase_receipts enable row level security;
create policy purchase_receipts_select on public.purchase_receipts for select to authenticated
  using (purchase_order_id in (select id from public.purchase_orders));
alter table public.purchase_receipt_items enable row level security;
create policy purchase_receipt_items_select on public.purchase_receipt_items for select to authenticated
  using (receipt_id in (select id from public.purchase_receipts));

-- -----------------------------------------------------------------------------
-- RPC de compras
-- -----------------------------------------------------------------------------
create or replace function public.set_purchase_order_status(
  p_purchase_order_id uuid,
  p_status public.purchase_order_status
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders where id = p_purchase_order_id for update;
  if not found then
    perform private.fail('not_found', 'La orden de compra no existe.');
  end if;
  perform private.require_warehouse(v_po.warehouse_id);

  if p_status = 'ordered' then
    perform private.require_permission(v_po.organization_id, 'purchases.approve');
    if v_po.status not in ('quote_requested', 'draft') then
      perform private.fail('invalid_status', 'Solo se emiten órdenes en borrador o en cotización.');
    end if;
    if not exists (select 1 from public.purchase_order_items where purchase_order_id = v_po.id) then
      perform private.fail('items_required', 'Agregá al menos un producto antes de emitir la orden.');
    end if;
  elsif p_status = 'cancelled' then
    perform private.require_permission(v_po.organization_id, 'purchases.approve');
    if v_po.status in ('received', 'cancelled') then
      perform private.fail('invalid_status', 'La orden ya está cerrada.');
    end if;
    if exists (select 1 from public.purchase_receipts where purchase_order_id = v_po.id) then
      perform private.fail('has_receipts', 'La orden tiene recepciones: no se puede cancelar.');
    end if;
  elsif p_status in ('draft', 'quote_requested') then
    perform private.require_permission(v_po.organization_id, 'purchases.write');
    if v_po.status not in ('quote_requested', 'draft') then
      perform private.fail('invalid_status', 'La orden ya fue emitida.');
    end if;
  else
    perform private.fail('invalid_status', 'Ese estado se asigna automáticamente al recibir mercadería.');
  end if;

  perform set_config('app.doc_write', 'on', true);
  update public.purchase_orders
     set status = p_status,
         ordered_at = case when p_status = 'ordered' then now() else ordered_at end,
         approved_by = case when p_status = 'ordered' then (select auth.uid()) else approved_by end
   where id = v_po.id
   returning * into v_po;
  perform set_config('app.doc_write', 'off', true);

  if p_status = 'ordered' then
    perform private.notify(v_po.organization_id, 'pending_purchase', 'info',
      'Compra pendiente de recepción: ' || v_po.number,
      'La orden fue emitida al proveedor y espera la llegada de la mercadería.',
      '/compras/ordenes/' || v_po.id, 'purchases.receive', null, 'purchase_order', v_po.id,
      'pending_purchase:' || v_po.id);
  else
    perform private.resolve_notification(v_po.organization_id, 'pending_purchase:' || v_po.id);
  end if;
  return v_po;
end;
$$;

create or replace function public.receive_purchase_order(
  p_purchase_order_id uuid,
  p_items jsonb,          -- [{ "item_id", "quantity", "unit_cost"?, "lot_code"?, "expires_at"? }]
  p_idempotency_key text,
  p_supplier_document text default null,
  p_notes text default null,
  p_update_product_cost boolean default true
)
returns public.purchase_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_po public.purchase_orders;
  v_receipt public.purchase_receipts;
  v_line record;
  v_item public.purchase_order_items;
  v_cost numeric;
  v_pending numeric;
begin
  select * into v_po from public.purchase_orders where id = p_purchase_order_id for update;
  if not found then
    perform private.fail('not_found', 'La orden de compra no existe.');
  end if;
  perform private.require_permission(v_po.organization_id, 'purchases.receive');
  perform private.require_warehouse(v_po.warehouse_id);

  select * into v_receipt from public.purchase_receipts
  where organization_id = v_po.organization_id and idempotency_key = p_idempotency_key;
  if found then
    return v_receipt;
  end if;

  if v_po.status not in ('ordered', 'partially_received') then
    perform private.fail('invalid_status', 'Solo se recibe mercadería de órdenes emitidas.');
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail('items_required', 'Indicá las cantidades recibidas.');
  end if;

  insert into public.purchase_receipts (
    organization_id, purchase_order_id, warehouse_id, supplier_document, notes, idempotency_key)
  values (v_po.organization_id, v_po.id, v_po.warehouse_id,
          nullif(btrim(p_supplier_document), ''), nullif(btrim(p_notes), ''), p_idempotency_key)
  returning * into v_receipt;

  for v_line in
    select (e ->> 'item_id')::uuid as item_id,
           (e ->> 'quantity')::numeric as quantity,
           nullif(e ->> 'unit_cost', '')::numeric as unit_cost,
           nullif(btrim(e ->> 'lot_code'), '') as lot_code,
           nullif(e ->> 'expires_at', '')::date as expires_at
    from jsonb_array_elements(p_items) e
  loop
    continue when coalesce(v_line.quantity, 0) = 0;
    select * into v_item from public.purchase_order_items
    where id = v_line.item_id and purchase_order_id = v_po.id for update;
    if not found then
      perform private.fail('item_not_found', 'Un ítem no pertenece a esta orden.');
    end if;
    v_pending := v_item.quantity - v_item.quantity_received;
    if v_line.quantity < 0 or v_line.quantity > v_pending then
      perform private.fail('over_receipt', format(
        'No se puede recibir más de lo pendiente (%s).', trim(to_char(v_pending, 'FM999999999990.###'))));
    end if;
    v_cost := coalesce(v_line.unit_cost, v_item.unit_cost);

    insert into public.purchase_receipt_items (
      organization_id, receipt_id, purchase_order_item_id, variant_id, quantity, unit_cost, lot_code, expires_at)
    values (v_po.organization_id, v_receipt.id, v_item.id, v_item.variant_id, v_line.quantity, v_cost,
            v_line.lot_code, v_line.expires_at);

    perform private.post_movement(v_po.organization_id, v_item.variant_id, v_po.warehouse_id,
      'purchase_receipt', v_line.quantity, v_cost, null, v_line.lot_code, v_line.expires_at,
      'Recepción ' || v_receipt.number || ' de ' || v_po.number, 'purchase_receipt', v_receipt.id,
      'receipt:' || v_receipt.id || ':' || v_item.id);

    perform set_config('app.doc_write', 'on', true);
    update public.purchase_order_items
       set quantity_received = quantity_received + v_line.quantity
     where id = v_item.id;
    perform set_config('app.doc_write', 'off', true);

    if p_update_product_cost and v_cost > 0 then
      update public.products p set cost_price = v_cost
      from public.product_variants v
      where v.id = v_item.variant_id and p.id = v.product_id and v.is_default;
      update public.product_variants set cost_price = v_cost
      where id = v_item.variant_id and not is_default;
    end if;
  end loop;

  if not exists (select 1 from public.purchase_receipt_items where receipt_id = v_receipt.id) then
    perform private.fail('items_required', 'Indicá al menos una cantidad recibida mayor a cero.');
  end if;

  perform set_config('app.doc_write', 'on', true);
  update public.purchase_orders
     set status = case when exists (
                    select 1 from public.purchase_order_items i
                    where i.purchase_order_id = v_po.id and i.quantity_received < i.quantity)
                  then 'partially_received'::public.purchase_order_status
                  else 'received'::public.purchase_order_status end
   where id = v_po.id
   returning * into v_po;
  perform set_config('app.doc_write', 'off', true);

  if v_po.status = 'received' then
    perform private.resolve_notification(v_po.organization_id, 'pending_purchase:' || v_po.id);
  end if;
  return v_receipt;
end;
$$;

-- Sugerencia de reposición: productos en o bajo el mínimo, con el
-- proveedor preferido y la cantidad para llegar al máximo (o reorder_qty).
create or replace function public.reorder_suggestions(p_organization_id uuid)
returns table (
  product_id uuid,
  variant_id uuid,
  sku text,
  name text,
  on_hand numeric,
  incoming numeric,
  min_stock numeric,
  max_stock numeric,
  suggested_qty numeric,
  supplier_id uuid,
  supplier_name text,
  unit_cost numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with stock as (
    select v.id as variant_id, v.product_id, coalesce(sum(b.on_hand), 0) as on_hand
    from public.product_variants v
    left join public.inventory_balances b on b.variant_id = v.id
    where v.organization_id = p_organization_id and v.deleted_at is null and v.is_default
    group by v.id, v.product_id
  ),
  incoming as (
    select i.variant_id, sum(i.quantity - i.quantity_received) as qty
    from public.purchase_order_items i
    join public.purchase_orders po on po.id = i.purchase_order_id
    where po.organization_id = p_organization_id and po.status in ('ordered', 'partially_received')
    group by i.variant_id
  )
  select p.id, s.variant_id, p.sku, p.name, s.on_hand, coalesce(inc.qty, 0), p.min_stock, p.max_stock,
         greatest(coalesce(p.reorder_qty, coalesce(p.max_stock, p.min_stock * 2) - s.on_hand - coalesce(inc.qty, 0)), 0),
         sp.supplier_id, sup.name, coalesce(sp.cost_price, p.cost_price)
  from stock s
  join public.products p on p.id = s.product_id
  left join incoming inc on inc.variant_id = s.variant_id
  left join lateral (
    select x.supplier_id, x.cost_price from public.supplier_products x
    where x.variant_id = s.variant_id order by x.is_preferred desc, x.cost_price nulls last limit 1
  ) sp on true
  left join public.suppliers sup on sup.id = sp.supplier_id
  where p.deleted_at is null and p.status = 'active' and p.min_stock > 0
    and s.on_hand + coalesce(inc.qty, 0) <= p.min_stock
  order by (s.on_hand / nullif(p.min_stock, 0)) nulls first, p.name;
$$;
