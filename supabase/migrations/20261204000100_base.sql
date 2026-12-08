-- =============================================================================
-- 0100 · Base: esquemas, extensiones, tipos y utilidades comunes
-- -----------------------------------------------------------------------------
-- Convenciones del modelo:
--   * Toda tabla de negocio tiene organization_id y RLS habilitado.
--   * Las claves foráneas entre tablas de negocio son compuestas
--     (organization_id, id) para que Postgres impida enlazar registros de
--     otra organización aunque se conozca su UUID.
--   * Eliminación lógica con deleted_at en maestros (productos, clientes...).
--   * Las funciones auxiliares de seguridad viven en el esquema "private",
--     que NO se expone por la API REST.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- -----------------------------------------------------------------------------
-- Tipos enumerados
-- -----------------------------------------------------------------------------
create type public.member_status as enum ('active', 'suspended');
create type public.organization_status as enum ('active', 'suspended');
create type public.product_status as enum ('active', 'inactive', 'discontinued');

create type public.movement_type as enum (
  'initial',            -- stock inicial
  'manual_in',          -- entrada manual
  'manual_out',         -- salida manual
  'adjustment_in',      -- ajuste positivo (requiere motivo)
  'adjustment_out',     -- ajuste negativo (requiere motivo)
  'loss',               -- pérdida, merma, rotura, vencimiento
  'purchase_receipt',   -- recepción de compra
  'supplier_return',    -- devolución a proveedor
  'sale_shipment',      -- entrega de venta
  'customer_return',    -- devolución de cliente
  'transfer_out',       -- salida por transferencia
  'transfer_in',        -- entrada por transferencia
  'count_adjustment'    -- diferencia de inventario físico
);

create type public.transfer_status as enum ('pending', 'in_transit', 'received', 'cancelled');
create type public.stock_count_status as enum ('draft', 'posted', 'cancelled');
create type public.purchase_order_status as enum (
  'quote_requested', 'draft', 'ordered', 'partially_received', 'received', 'cancelled'
);
create type public.sales_order_status as enum (
  'quote', 'confirmed', 'partially_shipped', 'shipped', 'cancelled'
);
create type public.party_kind as enum ('person', 'company');
create type public.customer_status as enum ('lead', 'active', 'inactive');
create type public.interaction_kind as enum ('note', 'call', 'meeting', 'email', 'task');
create type public.finance_kind as enum ('income', 'expense');
create type public.notification_severity as enum ('info', 'warning', 'critical');
create type public.dsr_type as enum ('access', 'rectification', 'update', 'deletion', 'confidentiality');
create type public.dsr_status as enum ('received', 'in_progress', 'completed', 'rejected');

-- -----------------------------------------------------------------------------
-- Utilidades
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Convierte texto a uuid sin lanzar error (para rutas de Storage).
create or replace function private.try_uuid(p_value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_value::uuid;
exception when others then
  return null;
end;
$$;

-- Error de negocio uniforme: el frontend muestra "message" al usuario y
-- usa "hint" como código estable.
create or replace function private.fail(p_code text, p_message text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = 'P0001', message = p_message, hint = p_code;
end;
$$;

-- Días hábiles (lunes a viernes). No contempla feriados: ver docs/privacidad.md.
create or replace function private.add_business_days(p_from timestamptz, p_days int)
returns timestamptz
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_date timestamptz := p_from;
  v_added int := 0;
begin
  while v_added < p_days loop
    v_date := v_date + interval '1 day';
    if extract(isodow from v_date) < 6 then
      v_added := v_added + 1;
    end if;
  end loop;
  return v_date;
end;
$$;
