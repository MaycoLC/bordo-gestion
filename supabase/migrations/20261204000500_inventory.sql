-- =============================================================================
-- 0500 · Inventario: saldos, movimientos, transferencias e inventarios físicos
-- -----------------------------------------------------------------------------
-- Regla central: el stock SOLO cambia a través de private.post_movement(),
-- que en una única transacción bloquea el saldo (SELECT ... FOR UPDATE),
-- valida, registra el movimiento inmutable y actualiza el saldo.
-- authenticated no tiene INSERT/UPDATE/DELETE sobre saldos ni movimientos
-- (ver 1200) y un trigger rechaza cambios de saldo fuera de ese contexto.
-- =============================================================================

create table public.inventory_balances (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null,
  variant_id           uuid not null,
  warehouse_id         uuid not null,
  on_hand              numeric(14,3) not null default 0,
  reserved             numeric(14,3) not null default 0 check (reserved >= 0),
  committed            numeric(14,3) not null default 0 check (committed >= 0),
  in_transit           numeric(14,3) not null default 0 check (in_transit >= 0),
  available            numeric(14,3) generated always as (on_hand - reserved - committed) stored,
  avg_cost             numeric(14,4) not null default 0 check (avg_cost >= 0),
  default_location_id  uuid,
  last_movement_at     timestamptz,
  updated_at           timestamptz not null default now(),
  unique (organization_id, variant_id, warehouse_id),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade,
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id) on delete cascade,
  foreign key (warehouse_id, default_location_id) references public.warehouse_locations (warehouse_id, id)
);
create index inventory_balances_warehouse_idx on public.inventory_balances (warehouse_id);
create index inventory_balances_variant_idx on public.inventory_balances (variant_id);

create table public.inventory_movements (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  variant_id       uuid not null,
  warehouse_id     uuid not null,
  location_id      uuid,
  movement_type    public.movement_type not null,
  quantity         numeric(14,3) not null check (quantity <> 0),
  unit_cost        numeric(14,4) not null default 0 check (unit_cost >= 0),
  balance_after    numeric(14,3) not null,
  lot_code         text check (lot_code ~ '^[A-Za-z0-9._/-]{1,40}$'),
  expires_at       date,
  reason           text check (char_length(reason) <= 500),
  reference_type   text check (reference_type in (
                     'manual', 'purchase_receipt', 'sales_order', 'sales_return',
                     'stock_transfer', 'stock_count', 'demo')),
  reference_id     uuid,
  idempotency_key  text not null check (char_length(idempotency_key) between 8 and 120),
  occurred_at      timestamptz not null default now(),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id) on delete cascade,
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id) on delete cascade,
  foreign key (warehouse_id, location_id) references public.warehouse_locations (warehouse_id, id),
  -- el signo debe coincidir con el tipo de movimiento
  constraint movement_sign check (
    (movement_type in ('initial','manual_in','adjustment_in','purchase_receipt','customer_return','transfer_in') and quantity > 0)
    or (movement_type in ('manual_out','adjustment_out','loss','supplier_return','sale_shipment','transfer_out') and quantity < 0)
    or movement_type = 'count_adjustment'
  )
);
create index inventory_movements_org_occurred_idx on public.inventory_movements (organization_id, occurred_at desc);
create index inventory_movements_variant_wh_idx on public.inventory_movements (variant_id, warehouse_id, occurred_at desc);
create index inventory_movements_reference_idx on public.inventory_movements (reference_type, reference_id);
create index inventory_movements_lot_idx on public.inventory_movements (variant_id, warehouse_id, lot_code)
  where lot_code is not null;
create index inventory_movements_location_idx on public.inventory_movements (warehouse_id, location_id)
  where location_id is not null;

create trigger inventory_movements_immutable before update or delete on public.inventory_movements
  for each row execute function private.block_mutation();

-- Rechaza cualquier escritura de saldo que no venga de una función de movimiento,
-- incluso con service_role. Las funciones activan app.stock_write solo
-- durante su propia operación.
create or replace function private.guard_balance_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.purge_org', true) = 'on' then
    return coalesce(new, old);
  end if;
  if current_setting('app.stock_write', true) is distinct from 'on' then
    raise exception using
      errcode = 'P0001',
      message = 'El stock solo puede modificarse registrando un movimiento de inventario.',
      hint = 'stock_requires_movement';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger inventory_balances_guard before insert or update or delete on public.inventory_balances
  for each row execute function private.guard_balance_write();

-- -----------------------------------------------------------------------------
-- Núcleo: registra un movimiento y actualiza el saldo de forma atómica.
-- -----------------------------------------------------------------------------
create or replace function private.lock_balance(p_org uuid, p_variant uuid, p_warehouse uuid)
returns public.inventory_balances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance public.inventory_balances;
begin
  perform set_config('app.stock_write', 'on', true);
  insert into public.inventory_balances (organization_id, variant_id, warehouse_id)
  values (p_org, p_variant, p_warehouse)
  on conflict (organization_id, variant_id, warehouse_id) do nothing;
  perform set_config('app.stock_write', 'off', true);

  select * into v_balance
  from public.inventory_balances
  where organization_id = p_org and variant_id = p_variant and warehouse_id = p_warehouse
  for update;
  return v_balance;
end;
$$;

create or replace function private.post_movement(
  p_org uuid,
  p_variant uuid,
  p_warehouse uuid,
  p_type public.movement_type,
  p_quantity numeric,             -- con signo
  p_unit_cost numeric,
  p_location uuid,
  p_lot_code text,
  p_expires_at date,
  p_reason text,
  p_reference_type text,
  p_reference_id uuid,
  p_idempotency_key text,
  p_occurred_at timestamptz default now()
)
returns public.inventory_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance public.inventory_balances;
  v_movement public.inventory_movements;
  v_allow_negative boolean;
  v_new_on_hand numeric;
  v_new_avg numeric;
  v_cost numeric;
begin
  if p_quantity is null or p_quantity = 0 then
    perform private.fail('invalid_quantity', 'La cantidad debe ser distinta de cero.');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    perform private.fail('idempotency_required', 'Falta la clave de idempotencia de la operación.');
  end if;

  v_balance := private.lock_balance(p_org, p_variant, p_warehouse);

  -- Idempotencia: se verifica DESPUÉS de obtener el bloqueo, así una
  -- segunda llamada concurrente con la misma clave ve la primera ya confirmada.
  select * into v_movement
  from public.inventory_movements
  where organization_id = p_org and idempotency_key = p_idempotency_key;
  if found then
    return v_movement;
  end if;

  select coalesce(s.allow_negative_stock, false) into v_allow_negative
  from public.organization_settings s where s.organization_id = p_org;

  v_new_on_hand := v_balance.on_hand + p_quantity;
  if p_quantity < 0 and v_new_on_hand < 0 and not coalesce(v_allow_negative, false) then
    perform private.fail('insufficient_stock', format(
      'Stock insuficiente: hay %s y se intentó descontar %s.',
      trim(to_char(v_balance.on_hand, 'FM999999999990.###')),
      trim(to_char(abs(p_quantity), 'FM999999999990.###'))));
  end if;

  -- Costo promedio ponderado por depósito en entradas valorizadas.
  v_cost := coalesce(p_unit_cost, 0);
  if p_quantity > 0 and v_cost > 0 then
    v_new_avg := case
      when greatest(v_balance.on_hand, 0) + p_quantity > 0
        then (greatest(v_balance.on_hand, 0) * v_balance.avg_cost + p_quantity * v_cost)
             / (greatest(v_balance.on_hand, 0) + p_quantity)
      else v_cost end;
  else
    v_new_avg := v_balance.avg_cost;
    if v_cost = 0 then
      v_cost := v_balance.avg_cost;
    end if;
  end if;

  perform set_config('app.stock_write', 'on', true);
  update public.inventory_balances
     set on_hand = v_new_on_hand,
         avg_cost = round(v_new_avg, 4),
         last_movement_at = now(),
         updated_at = now()
   where id = v_balance.id;
  perform set_config('app.stock_write', 'off', true);

  insert into public.inventory_movements (
    organization_id, variant_id, warehouse_id, location_id, movement_type, quantity,
    unit_cost, balance_after, lot_code, expires_at, reason, reference_type, reference_id,
    idempotency_key, occurred_at)
  values (
    p_org, p_variant, p_warehouse, p_location, p_type, p_quantity,
    round(v_cost, 4), v_new_on_hand, nullif(btrim(p_lot_code), ''), p_expires_at,
    nullif(btrim(p_reason), ''), p_reference_type, p_reference_id,
    p_idempotency_key, coalesce(p_occurred_at, now()))
  returning * into v_movement;

  return v_movement;
end;
$$;

-- Cambia reservado / comprometido / en tránsito con bloqueo y validación.
create or replace function private.adjust_allocation(
  p_org uuid, p_variant uuid, p_warehouse uuid, p_field text, p_delta numeric, p_check_available boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance public.inventory_balances;
  v_allow_negative boolean;
begin
  if p_field not in ('reserved', 'committed', 'in_transit') then
    perform private.fail('invalid_field', 'Campo de stock inválido.');
  end if;
  v_balance := private.lock_balance(p_org, p_variant, p_warehouse);

  select coalesce(s.allow_negative_stock, false) into v_allow_negative
  from public.organization_settings s where s.organization_id = p_org;

  if p_check_available and p_delta > 0 and v_balance.available < p_delta and not coalesce(v_allow_negative, false) then
    perform private.fail('insufficient_available', format(
      'Stock disponible insuficiente: hay %s disponibles y se necesitan %s.',
      trim(to_char(v_balance.available, 'FM999999999990.###')),
      trim(to_char(p_delta, 'FM999999999990.###'))));
  end if;

  perform set_config('app.stock_write', 'on', true);
  execute format(
    'update public.inventory_balances set %I = greatest(%I + $1, 0), updated_at = now() where id = $2',
    p_field, p_field)
  using p_delta, v_balance.id;
  perform set_config('app.stock_write', 'off', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- Alertas de stock mínimo / agotado (por producto, sumando depósitos)
-- -----------------------------------------------------------------------------
create or replace function private.check_stock_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_product record;
  v_total numeric;
  v_alerts boolean;
begin
  if current_setting('app.purge_org', true) = 'on' or new.on_hand is not distinct from old.on_hand then
    return new;
  end if;

  select coalesce(s.low_stock_alerts, true) into v_alerts
  from public.organization_settings s where s.organization_id = new.organization_id;
  if not coalesce(v_alerts, true) then
    return new;
  end if;

  select p.id, p.name, p.sku, p.min_stock, pv.id as variant_id, pv.name as variant_name, pv.is_default
    into v_product
  from public.product_variants pv
  join public.products p on p.id = pv.product_id
  where pv.id = new.variant_id;

  if v_product.min_stock is null or v_product.min_stock = 0 then
    return new;
  end if;

  select coalesce(sum(b.on_hand), 0) into v_total
  from public.inventory_balances b where b.variant_id = new.variant_id;

  if v_total <= 0 then
    perform private.resolve_notification(new.organization_id, 'low_stock:' || new.variant_id);
    perform private.notify(new.organization_id, 'out_of_stock', 'critical',
      'Sin stock: ' || v_product.name,
      format('El producto %s (%s) se agotó en todos los depósitos.', v_product.name, v_product.sku),
      '/productos/' || v_product.id, 'inventory.read', null, 'product', v_product.id,
      'out_of_stock:' || new.variant_id);
  elsif v_total <= v_product.min_stock then
    perform private.resolve_notification(new.organization_id, 'out_of_stock:' || new.variant_id);
    perform private.notify(new.organization_id, 'low_stock', 'warning',
      'Stock bajo: ' || v_product.name,
      format('Quedan %s unidades; el mínimo es %s.',
        trim(to_char(v_total, 'FM999999999990.###')), trim(to_char(v_product.min_stock, 'FM999999999990.###'))),
      '/productos/' || v_product.id, 'inventory.read', null, 'product', v_product.id,
      'low_stock:' || new.variant_id);
  else
    perform private.resolve_notification(new.organization_id, 'low_stock:' || new.variant_id);
    perform private.resolve_notification(new.organization_id, 'out_of_stock:' || new.variant_id);
  end if;
  return new;
end;
$$;
create trigger inventory_balances_stock_alert after update of on_hand on public.inventory_balances
  for each row execute function private.check_stock_alert();

-- Movimientos manuales de valor alto: aviso de posible actividad sospechosa.
create or replace function private.check_suspicious_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_threshold numeric;
  v_value numeric := abs(new.quantity) * new.unit_cost;
begin
  if new.movement_type not in ('adjustment_out', 'loss', 'manual_out', 'count_adjustment') then
    return new;
  end if;
  select s.suspicious_adjustment_value into v_threshold
  from public.organization_settings s where s.organization_id = new.organization_id;
  if v_threshold is not null and v_threshold > 0 and new.quantity < 0 and v_value >= v_threshold then
    perform private.notify(new.organization_id, 'suspicious_activity', 'critical',
      'Salida de stock de valor alto',
      format('Se registró una salida (%s) valorizada en %s. Verificá que sea correcta.',
        new.movement_type, trim(to_char(v_value, 'FM999999999990.00'))),
      '/inventario/movimientos', 'audit.read', null, 'inventory_movement', new.id, null);
  end if;
  return new;
end;
$$;
create trigger inventory_movements_suspicious after insert on public.inventory_movements
  for each row execute function private.check_suspicious_movement();

-- -----------------------------------------------------------------------------
-- RPC: movimiento manual (entrada, salida, ajuste, pérdida, stock inicial)
-- -----------------------------------------------------------------------------
create or replace function public.register_stock_movement(
  p_organization_id uuid,
  p_variant_id uuid,
  p_warehouse_id uuid,
  p_movement_type public.movement_type,
  p_quantity numeric,
  p_idempotency_key text,
  p_unit_cost numeric default null,
  p_location_id uuid default null,
  p_lot_code text default null,
  p_expires_at date default null,
  p_reason text default null,
  p_occurred_at timestamptz default null
)
returns public.inventory_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sign int;
  v_permission text;
begin
  if p_movement_type in ('initial', 'manual_in') then
    v_sign := 1; v_permission := 'inventory.move';
  elsif p_movement_type = 'manual_out' then
    v_sign := -1; v_permission := 'inventory.move';
  elsif p_movement_type = 'adjustment_in' then
    v_sign := 1; v_permission := 'inventory.adjust';
  elsif p_movement_type in ('adjustment_out', 'loss') then
    v_sign := -1; v_permission := 'inventory.adjust';
  else
    perform private.fail('invalid_movement_type',
      'Ese tipo de movimiento se registra desde su documento (compra, venta, transferencia o conteo).');
  end if;

  perform private.require_permission(p_organization_id, v_permission);
  perform private.require_warehouse(p_warehouse_id);

  if p_quantity is null or p_quantity <= 0 then
    perform private.fail('invalid_quantity', 'Ingresá una cantidad mayor a cero.');
  end if;
  if p_movement_type in ('adjustment_in', 'adjustment_out', 'loss', 'manual_out')
     and char_length(btrim(coalesce(p_reason, ''))) < 3 then
    perform private.fail('reason_required', 'Indicá el motivo del movimiento.');
  end if;
  if p_occurred_at is not null and (p_occurred_at > now() + interval '5 minutes' or p_occurred_at < now() - interval '30 days') then
    perform private.fail('invalid_date', 'La fecha de la operación debe estar dentro de los últimos 30 días.');
  end if;
  if not exists (
    select 1 from public.product_variants v
    join public.products p on p.id = v.product_id
    where v.id = p_variant_id and v.organization_id = p_organization_id
      and v.deleted_at is null and p.deleted_at is null
  ) then
    perform private.fail('variant_not_found', 'El producto no existe o fue dado de baja.');
  end if;

  return private.post_movement(
    p_organization_id, p_variant_id, p_warehouse_id, p_movement_type, v_sign * p_quantity,
    p_unit_cost, p_location_id, p_lot_code, p_expires_at, p_reason, 'manual', null,
    p_idempotency_key, coalesce(p_occurred_at, now()));
end;
$$;

-- -----------------------------------------------------------------------------
-- Transferencias entre depósitos
-- -----------------------------------------------------------------------------
create table public.stock_transfers (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references public.organizations (id) on delete cascade,
  number              text,
  from_warehouse_id   uuid not null,
  to_warehouse_id     uuid not null,
  status              public.transfer_status not null default 'pending',
  notes               text check (char_length(notes) <= 1000),
  idempotency_key     text check (char_length(idempotency_key) between 8 and 120),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  dispatched_by       uuid references auth.users (id) on delete set null,
  received_by         uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  dispatched_at       timestamptz,
  received_at         timestamptz,
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  unique (organization_id, idempotency_key),
  foreign key (organization_id, from_warehouse_id) references public.warehouses (organization_id, id),
  foreign key (organization_id, to_warehouse_id) references public.warehouses (organization_id, id),
  check (from_warehouse_id <> to_warehouse_id)
);
create index stock_transfers_org_created_idx on public.stock_transfers (organization_id, created_at desc);
create trigger stock_transfers_number before insert on public.stock_transfers
  for each row execute function private.assign_document_number('stock_transfer', 'TR');
create trigger stock_transfers_updated_at before update on public.stock_transfers
  for each row execute function private.set_updated_at();
create trigger stock_transfers_audit after insert or update on public.stock_transfers
  for each row execute function private.audit_row();

create table public.stock_transfer_items (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null,
  transfer_id        uuid not null,
  variant_id         uuid not null,
  quantity           numeric(14,3) not null check (quantity > 0),
  quantity_received  numeric(14,3) check (quantity_received >= 0),
  unique (transfer_id, variant_id),
  foreign key (organization_id, transfer_id) references public.stock_transfers (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

alter table public.stock_transfers enable row level security;
create policy stock_transfers_select on public.stock_transfers for select to authenticated
  using (
    organization_id in (select private.orgs_with_permission('inventory.read'))
    and (from_warehouse_id in (select private.accessible_warehouses())
         or to_warehouse_id in (select private.accessible_warehouses()))
  );
alter table public.stock_transfer_items enable row level security;
create policy stock_transfer_items_select on public.stock_transfer_items for select to authenticated
  using (transfer_id in (select id from public.stock_transfers));

create or replace function public.create_stock_transfer(
  p_organization_id uuid,
  p_from_warehouse_id uuid,
  p_to_warehouse_id uuid,
  p_items jsonb,                -- [{ "variant_id": uuid, "quantity": number }]
  p_idempotency_key text,
  p_notes text default null
)
returns public.stock_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item record;
begin
  perform private.require_permission(p_organization_id, 'inventory.transfer');
  perform private.require_warehouse(p_from_warehouse_id);

  select * into v_transfer from public.stock_transfers
  where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    return v_transfer;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform private.fail('items_required', 'Agregá al menos un producto a la transferencia.');
  end if;

  insert into public.stock_transfers (organization_id, from_warehouse_id, to_warehouse_id, notes, idempotency_key)
  values (p_organization_id, p_from_warehouse_id, p_to_warehouse_id, nullif(btrim(p_notes), ''), p_idempotency_key)
  returning * into v_transfer;

  for v_item in
    select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'quantity')::numeric) as quantity
    from jsonb_array_elements(p_items) e
    group by 1
  loop
    if v_item.quantity is null or v_item.quantity <= 0 then
      perform private.fail('invalid_quantity', 'Todas las cantidades deben ser mayores a cero.');
    end if;
    insert into public.stock_transfer_items (organization_id, transfer_id, variant_id, quantity)
    values (p_organization_id, v_transfer.id, v_item.variant_id, v_item.quantity);
    perform private.adjust_allocation(p_organization_id, v_item.variant_id, p_from_warehouse_id,
      'committed', v_item.quantity, true);
  end loop;

  return v_transfer;
end;
$$;

create or replace function public.dispatch_stock_transfer(p_transfer_id uuid)
returns public.stock_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
begin
  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if not found then
    perform private.fail('not_found', 'La transferencia no existe.');
  end if;
  perform private.require_permission(v_transfer.organization_id, 'inventory.transfer');
  perform private.require_warehouse(v_transfer.from_warehouse_id);
  if v_transfer.status <> 'pending' then
    perform private.fail('invalid_status', 'Solo se despachan transferencias pendientes.');
  end if;

  for v_item in select * from public.stock_transfer_items where transfer_id = v_transfer.id loop
    perform private.adjust_allocation(v_transfer.organization_id, v_item.variant_id,
      v_transfer.from_warehouse_id, 'committed', -v_item.quantity, false);
    perform private.post_movement(v_transfer.organization_id, v_item.variant_id, v_transfer.from_warehouse_id,
      'transfer_out', -v_item.quantity, null, null, null, null,
      'Transferencia ' || v_transfer.number, 'stock_transfer', v_transfer.id,
      'transfer_out:' || v_item.id);
    perform private.adjust_allocation(v_transfer.organization_id, v_item.variant_id,
      v_transfer.to_warehouse_id, 'in_transit', v_item.quantity, false);
  end loop;

  update public.stock_transfers
     set status = 'in_transit', dispatched_at = now(), dispatched_by = (select auth.uid())
   where id = v_transfer.id
   returning * into v_transfer;
  return v_transfer;
end;
$$;

create or replace function public.receive_stock_transfer(
  p_transfer_id uuid,
  p_items jsonb default null      -- [{ "item_id": uuid, "quantity_received": number }]; null = todo
)
returns public.stock_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
  v_received numeric;
  v_cost numeric;
  v_shortfall boolean := false;
begin
  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if not found then
    perform private.fail('not_found', 'La transferencia no existe.');
  end if;
  perform private.require_permission(v_transfer.organization_id, 'inventory.transfer');
  perform private.require_warehouse(v_transfer.to_warehouse_id);
  if v_transfer.status <> 'in_transit' then
    perform private.fail('invalid_status', 'Solo se reciben transferencias en tránsito.');
  end if;

  for v_item in select * from public.stock_transfer_items where transfer_id = v_transfer.id loop
    v_received := v_item.quantity;
    if p_items is not null then
      select (e ->> 'quantity_received')::numeric into v_received
      from jsonb_array_elements(p_items) e
      where (e ->> 'item_id')::uuid = v_item.id;
      v_received := coalesce(v_received, v_item.quantity);
    end if;
    if v_received < 0 or v_received > v_item.quantity then
      perform private.fail('invalid_quantity', 'La cantidad recibida no puede superar la despachada.');
    end if;
    if v_received < v_item.quantity then
      v_shortfall := true;
    end if;

    select m.unit_cost into v_cost from public.inventory_movements m
    where m.organization_id = v_transfer.organization_id and m.idempotency_key = 'transfer_out:' || v_item.id;

    perform private.adjust_allocation(v_transfer.organization_id, v_item.variant_id,
      v_transfer.to_warehouse_id, 'in_transit', -v_item.quantity, false);
    if v_received > 0 then
      perform private.post_movement(v_transfer.organization_id, v_item.variant_id, v_transfer.to_warehouse_id,
        'transfer_in', v_received, v_cost, null, null, null,
        'Transferencia ' || v_transfer.number, 'stock_transfer', v_transfer.id,
        'transfer_in:' || v_item.id);
    end if;
    update public.stock_transfer_items set quantity_received = v_received where id = v_item.id;
  end loop;

  update public.stock_transfers
     set status = 'received', received_at = now(), received_by = (select auth.uid())
   where id = v_transfer.id
   returning * into v_transfer;

  if v_shortfall then
    perform private.notify(v_transfer.organization_id, 'important_change', 'warning',
      'Transferencia recibida con faltantes',
      format('La transferencia %s llegó con menos unidades de las despachadas.', v_transfer.number),
      '/inventario/transferencias/' || v_transfer.id, 'inventory.adjust', null,
      'stock_transfer', v_transfer.id, null);
  end if;
  return v_transfer;
end;
$$;

create or replace function public.cancel_stock_transfer(p_transfer_id uuid)
returns public.stock_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.stock_transfers;
  v_item public.stock_transfer_items;
begin
  select * into v_transfer from public.stock_transfers where id = p_transfer_id for update;
  if not found then
    perform private.fail('not_found', 'La transferencia no existe.');
  end if;
  perform private.require_permission(v_transfer.organization_id, 'inventory.transfer');
  perform private.require_warehouse(v_transfer.from_warehouse_id);
  if v_transfer.status <> 'pending' then
    perform private.fail('invalid_status', 'Solo se cancelan transferencias que todavía no se despacharon.');
  end if;
  for v_item in select * from public.stock_transfer_items where transfer_id = v_transfer.id loop
    perform private.adjust_allocation(v_transfer.organization_id, v_item.variant_id,
      v_transfer.from_warehouse_id, 'committed', -v_item.quantity, false);
  end loop;
  update public.stock_transfers set status = 'cancelled' where id = v_transfer.id returning * into v_transfer;
  return v_transfer;
end;
$$;

-- -----------------------------------------------------------------------------
-- Inventarios físicos (conteos)
-- -----------------------------------------------------------------------------
create table public.stock_counts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  number           text,
  warehouse_id     uuid not null,
  status           public.stock_count_status not null default 'draft',
  notes            text check (char_length(notes) <= 1000),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  posted_by        uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  posted_at        timestamptz,
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id)
);
create trigger stock_counts_number before insert on public.stock_counts
  for each row execute function private.assign_document_number('stock_count', 'CI');
create trigger stock_counts_updated_at before update on public.stock_counts
  for each row execute function private.set_updated_at();
create trigger stock_counts_audit after insert or update on public.stock_counts
  for each row execute function private.audit_row();

create table public.stock_count_items (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  count_id         uuid not null,
  variant_id       uuid not null,
  expected_qty     numeric(14,3) not null,
  counted_qty      numeric(14,3) check (counted_qty >= 0),
  difference       numeric(14,3),
  counted_by       uuid references auth.users (id) on delete set null,
  counted_at       timestamptz,
  unique (count_id, variant_id),
  foreign key (organization_id, count_id) references public.stock_counts (organization_id, id) on delete cascade,
  foreign key (organization_id, variant_id) references public.product_variants (organization_id, id)
);

alter table public.stock_counts enable row level security;
create policy stock_counts_select on public.stock_counts for select to authenticated
  using (organization_id in (select private.orgs_with_permission('inventory.read'))
         and warehouse_id in (select private.accessible_warehouses()));

alter table public.stock_count_items enable row level security;
create policy stock_count_items_select on public.stock_count_items for select to authenticated
  using (count_id in (select id from public.stock_counts));
-- Solo se carga la cantidad contada, mientras el conteo está en borrador.
create policy stock_count_items_update on public.stock_count_items for update to authenticated
  using (
    organization_id in (select private.orgs_with_permission('inventory.count'))
    and count_id in (select id from public.stock_counts where status = 'draft')
  )
  with check (organization_id in (select private.orgs_with_permission('inventory.count')));

create or replace function private.guard_count_item_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.variant_id is distinct from old.variant_id
     or new.expected_qty is distinct from old.expected_qty
     or new.count_id is distinct from old.count_id
     or new.organization_id is distinct from old.organization_id then
    raise exception using errcode = 'P0001', message = 'Solo se puede cargar la cantidad contada.', hint = 'forbidden';
  end if;
  new.counted_at := now();
  new.counted_by := (select auth.uid());
  return new;
end;
$$;
create trigger stock_count_items_guard before update on public.stock_count_items
  for each row when (current_setting('app.stock_write', true) is distinct from 'on')
  execute function private.guard_count_item_update();

create or replace function public.create_stock_count(
  p_organization_id uuid,
  p_warehouse_id uuid,
  p_category_id uuid default null,
  p_notes text default null
)
returns public.stock_counts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
begin
  perform private.require_permission(p_organization_id, 'inventory.count');
  perform private.require_warehouse(p_warehouse_id);

  insert into public.stock_counts (organization_id, warehouse_id, notes)
  values (p_organization_id, p_warehouse_id, nullif(btrim(p_notes), ''))
  returning * into v_count;

  insert into public.stock_count_items (organization_id, count_id, variant_id, expected_qty)
  select p_organization_id, v_count.id, v.id, coalesce(b.on_hand, 0)
  from public.product_variants v
  join public.products p on p.id = v.product_id
  left join public.inventory_balances b on b.variant_id = v.id and b.warehouse_id = p_warehouse_id
  where v.organization_id = p_organization_id
    and v.deleted_at is null and v.is_active
    and p.deleted_at is null and p.status <> 'discontinued'
    and (p_category_id is null or p.category_id = p_category_id);

  return v_count;
end;
$$;

create or replace function public.post_stock_count(p_count_id uuid)
returns public.stock_counts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
  v_item public.stock_count_items;
  v_current numeric;
  v_diff numeric;
begin
  select * into v_count from public.stock_counts where id = p_count_id for update;
  if not found then
    perform private.fail('not_found', 'El inventario físico no existe.');
  end if;
  perform private.require_permission(v_count.organization_id, 'inventory.adjust');
  perform private.require_warehouse(v_count.warehouse_id);
  if v_count.status <> 'draft' then
    perform private.fail('invalid_status', 'Este inventario físico ya fue cerrado.');
  end if;

  for v_item in
    select * from public.stock_count_items where count_id = v_count.id and counted_qty is not null
  loop
    -- Se compara contra el saldo actual (con bloqueo), no contra la foto inicial,
    -- para no pisar movimientos registrados mientras se contaba.
    v_current := (private.lock_balance(v_count.organization_id, v_item.variant_id, v_count.warehouse_id)).on_hand;
    v_diff := v_item.counted_qty - v_current;
    if v_diff <> 0 then
      perform private.post_movement(v_count.organization_id, v_item.variant_id, v_count.warehouse_id,
        'count_adjustment', v_diff, null, null, null, null,
        'Inventario físico ' || v_count.number, 'stock_count', v_count.id,
        'count:' || v_item.id);
    end if;
    perform set_config('app.stock_write', 'on', true);
    update public.stock_count_items set difference = v_diff where id = v_item.id;
    perform set_config('app.stock_write', 'off', true);
  end loop;

  update public.stock_counts
     set status = 'posted', posted_at = now(), posted_by = (select auth.uid())
   where id = v_count.id
   returning * into v_count;
  return v_count;
end;
$$;

create or replace function public.cancel_stock_count(p_count_id uuid)
returns public.stock_counts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count public.stock_counts;
begin
  select * into v_count from public.stock_counts where id = p_count_id for update;
  if not found then
    perform private.fail('not_found', 'El inventario físico no existe.');
  end if;
  perform private.require_permission(v_count.organization_id, 'inventory.count');
  if v_count.status <> 'draft' then
    perform private.fail('invalid_status', 'Solo se cancelan conteos en borrador.');
  end if;
  update public.stock_counts set status = 'cancelled' where id = v_count.id returning * into v_count;
  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS de saldos y movimientos (solo lectura para usuarios)
-- -----------------------------------------------------------------------------
alter table public.inventory_balances enable row level security;
create policy inventory_balances_select on public.inventory_balances for select to authenticated
  using (
    organization_id in (select private.orgs_with_permission('inventory.read'))
    and warehouse_id in (select private.accessible_warehouses())
  );

alter table public.inventory_movements enable row level security;
create policy inventory_movements_select on public.inventory_movements for select to authenticated
  using (
    organization_id in (select private.orgs_with_permission('inventory.read'))
    and warehouse_id in (select private.accessible_warehouses())
  );

-- -----------------------------------------------------------------------------
-- Vistas de consulta (security_invoker: respetan el RLS de quien consulta)
-- -----------------------------------------------------------------------------
create view public.v_product_stock with (security_invoker = true) as
select
  p.id as product_id,
  p.organization_id,
  p.sku,
  p.barcode,
  p.name,
  p.status,
  p.category_id,
  c.name as category_name,
  p.brand_id,
  br.name as brand_name,
  u.code as unit_code,
  p.cost_price,
  p.sale_price,
  p.min_stock,
  p.max_stock,
  p.image_path,
  p.track_expiry,
  p.created_at,
  p.updated_at,
  coalesce(s.on_hand, 0) as on_hand,
  coalesce(s.reserved, 0) as reserved,
  coalesce(s.committed, 0) as committed,
  coalesce(s.in_transit, 0) as in_transit,
  coalesce(s.available, 0) as available,
  coalesce(s.stock_value, 0) as stock_value,
  coalesce(s.on_hand, 0) <= p.min_stock and p.min_stock > 0 as is_low_stock,
  (select count(*) from public.product_variants v2
    where v2.product_id = p.id and v2.deleted_at is null) as variant_count
from public.products p
left join public.product_categories c on c.id = p.category_id
left join public.brands br on br.id = p.brand_id
left join public.units_of_measure u on u.id = p.unit_id
left join lateral (
  select
    sum(b.on_hand) as on_hand,
    sum(b.reserved) as reserved,
    sum(b.committed) as committed,
    sum(b.in_transit) as in_transit,
    sum(b.available) as available,
    sum(greatest(b.on_hand, 0) * b.avg_cost) as stock_value
  from public.inventory_balances b
  join public.product_variants v on v.id = b.variant_id
  where v.product_id = p.id
) s on true
where p.deleted_at is null;

create view public.v_stock_by_location with (security_invoker = true) as
select
  m.organization_id,
  m.warehouse_id,
  m.location_id,
  m.variant_id,
  sum(m.quantity) as quantity
from public.inventory_movements m
where m.location_id is not null
group by m.organization_id, m.warehouse_id, m.location_id, m.variant_id
having sum(m.quantity) <> 0;

create view public.v_lot_stock with (security_invoker = true) as
select
  m.organization_id,
  m.warehouse_id,
  m.variant_id,
  m.lot_code,
  m.expires_at,
  sum(m.quantity) as quantity
from public.inventory_movements m
where m.lot_code is not null or m.expires_at is not null
group by m.organization_id, m.warehouse_id, m.variant_id, m.lot_code, m.expires_at
having sum(m.quantity) > 0;

-- Genera avisos de vencimiento (idempotente por lote). Se invoca desde el
-- panel y puede programarse con pg_cron (ver docs/supabase.md).
create or replace function public.refresh_expiry_alerts(p_organization_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days int;
  v_lot record;
  v_count int := 0;
begin
  perform private.require_permission(p_organization_id, 'inventory.read');
  select s.expiry_alert_days into v_days from public.organization_settings s
  where s.organization_id = p_organization_id;

  for v_lot in
    select l.*, p.name as product_name, p.id as product_id
    from (
      select m.warehouse_id, m.variant_id, m.lot_code, m.expires_at, sum(m.quantity) as quantity
      from public.inventory_movements m
      where m.organization_id = p_organization_id and m.expires_at is not null
      group by 1, 2, 3, 4
      having sum(m.quantity) > 0
    ) l
    join public.product_variants v on v.id = l.variant_id
    join public.products p on p.id = v.product_id
    where l.expires_at <= current_date + coalesce(v_days, 30)
  loop
    perform private.notify(p_organization_id, 'expiry',
      case when v_lot.expires_at < current_date then 'critical'::public.notification_severity
           else 'warning'::public.notification_severity end,
      case when v_lot.expires_at < current_date then 'Lote vencido: ' else 'Lote por vencer: ' end || v_lot.product_name,
      format('Lote %s vence el %s (%s unidades).', coalesce(v_lot.lot_code, 's/n'),
             to_char(v_lot.expires_at, 'DD/MM/YYYY'), trim(to_char(v_lot.quantity, 'FM999999999990.###'))),
      '/productos/' || v_lot.product_id, 'inventory.read', null, 'product', v_lot.product_id,
      'expiry:' || v_lot.variant_id || ':' || v_lot.warehouse_id || ':' || coalesce(v_lot.lot_code, '') || ':' || v_lot.expires_at);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
