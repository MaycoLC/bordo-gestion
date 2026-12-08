-- =============================================================================
-- Bajas seguras de depósitos y sucursales.
--
-- Dar de baja (deleted_at) o desactivar un depósito con stock o con documentos
-- abiertos dejaría saldos y pedidos inaccesibles desde la interfaz. Se exige
-- vaciarlo (transferencia o ajuste, que dejan movimiento) y cerrar sus
-- documentos antes. Lo mismo para una sucursal con depósitos vigentes.
-- Las comprobaciones corren con security definer para ver también lo que el
-- usuario no tiene permiso de leer (por ejemplo ventas abiertas).
-- =============================================================================

create or replace function private.guard_warehouse_retire()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.deleted_at is null and new.deleted_at is not null)
     or (old.is_active and not new.is_active) then
    if exists (
      select 1 from public.inventory_balances b
      where b.warehouse_id = old.id
        and (b.on_hand <> 0 or b.reserved > 0 or b.committed > 0 or b.in_transit > 0)
    ) then
      perform private.fail('warehouse_has_stock',
        'El depósito tiene stock. Transferilo o ajustalo a cero antes de darlo de baja o desactivarlo.');
    end if;

    if exists (select 1 from public.stock_transfers t
               where (t.from_warehouse_id = old.id or t.to_warehouse_id = old.id)
                 and t.status in ('pending', 'in_transit'))
       or exists (select 1 from public.purchase_orders po
                  where po.warehouse_id = old.id
                    and po.status in ('quote_requested', 'draft', 'ordered', 'partially_received'))
       or exists (select 1 from public.sales_orders so
                  where so.warehouse_id = old.id
                    and so.status in ('quote', 'confirmed', 'partially_shipped'))
       or exists (select 1 from public.stock_counts c
                  where c.warehouse_id = old.id and c.status = 'draft') then
      perform private.fail('warehouse_has_open_documents',
        'El depósito tiene transferencias, compras, ventas o conteos abiertos. Cerralos o cancelalos antes.');
    end if;
  end if;
  return new;
end;
$$;

create trigger warehouses_retire_guard before update on public.warehouses
  for each row execute function private.guard_warehouse_retire();

create or replace function private.guard_branch_retire()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null
     and exists (select 1 from public.warehouses w where w.branch_id = old.id and w.deleted_at is null) then
    perform private.fail('branch_has_warehouses',
      'La sucursal tiene depósitos. Dalos de baja o asignalos a otra sucursal antes.');
  end if;
  if old.is_active and not new.is_active
     and exists (select 1 from public.warehouses w where w.branch_id = old.id and w.deleted_at is null and w.is_active) then
    perform private.fail('branch_has_warehouses',
      'La sucursal tiene depósitos activos. Desactivalos o asignalos a otra sucursal antes.');
  end if;
  return new;
end;
$$;

create trigger branches_retire_guard before update on public.branches
  for each row execute function private.guard_branch_retire();
