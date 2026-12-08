-- =============================================================================
-- Idempotencia de entregas de pedidos.
--
-- post_movement() ya ignora una clave repetida, pero ship_sales_order()
-- seguía sumando quantity_shipped y liberando la reserva en el reintento, con
-- lo que un pedido podía figurar entregado sin descontar stock. Ahora la
-- función reconoce la clave antes de tocar nada y devuelve el pedido tal cual.
-- =============================================================================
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
  -- Reintento de la misma entrega (misma clave): devuelve el pedido sin
  -- volver a sumar cantidades ni liberar reservas.
  if exists (
    select 1 from public.inventory_movements m
    where m.organization_id = v_so.organization_id
      and m.reference_type = 'sales_order' and m.reference_id = v_so.id
      and left(m.idempotency_key, char_length(p_idempotency_key) + 1) = p_idempotency_key || ':'
  ) then
    return v_so;
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    perform private.fail('idempotency_required', 'Falta la clave de idempotencia de la operación.');
  end if;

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
