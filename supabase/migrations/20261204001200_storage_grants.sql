-- =============================================================================
-- 1200 · Storage privado y privilegios mínimos
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Buckets privados. Rutas: {organization_id}/...
--   product-images : {org}/{product_id}/{archivo}
--   org-assets     : {org}/logo.{ext}
--   documents      : {org}/{module}/{entity_id}/{archivo}  module ∈ purchases|sales|crm|finance
-- SVG excluido: puede contener scripts.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('product-images', 'product-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('org-assets', 'org-assets', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('documents', 'documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function private.storage_document_permission(p_name text, p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case (string_to_array(p_name, '/'))[2]
    when 'purchases' then 'purchases.' || case when p_action = 'read' then 'read' else 'write' end
    when 'sales'     then 'sales.'     || case when p_action = 'read' then 'read' else 'write' end
    when 'crm'       then 'customers.' || case when p_action = 'read' then 'read' else 'write' end
    when 'finance'   then 'finance.'   || case when p_action = 'read' then 'read' else 'write' end
  end;
$$;

create or replace function private.storage_can(p_bucket text, p_name text, p_action text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_bucket = 'product-images' then
      private.has_permission(private.try_uuid((string_to_array(p_name, '/'))[1]),
        case when p_action = 'read' then 'products.read' else 'products.write' end)
    when p_bucket = 'org-assets' then
      case when p_action = 'read'
        then private.is_member(private.try_uuid((string_to_array(p_name, '/'))[1]))
        else private.has_permission(private.try_uuid((string_to_array(p_name, '/'))[1]), 'settings.manage') end
    when p_bucket = 'documents' then
      coalesce(private.has_permission(
        private.try_uuid((string_to_array(p_name, '/'))[1]),
        private.storage_document_permission(p_name, p_action)), false)
    else false
  end;
$$;

create policy "Lectura de archivos por permiso" on storage.objects for select to authenticated
  using (bucket_id in ('product-images', 'org-assets', 'documents')
         and private.storage_can(bucket_id, name, 'read'));
create policy "Subida de archivos por permiso" on storage.objects for insert to authenticated
  with check (bucket_id in ('product-images', 'org-assets', 'documents')
              and private.storage_can(bucket_id, name, 'write'));
create policy "Reemplazo de archivos por permiso" on storage.objects for update to authenticated
  using (bucket_id in ('product-images', 'org-assets', 'documents')
         and private.storage_can(bucket_id, name, 'write'))
  with check (bucket_id in ('product-images', 'org-assets', 'documents')
              and private.storage_can(bucket_id, name, 'write'));
create policy "Borrado de archivos por permiso" on storage.objects for delete to authenticated
  using (bucket_id in ('product-images', 'org-assets', 'documents')
         and private.storage_can(bucket_id, name, 'write'));

-- -----------------------------------------------------------------------------
-- Privilegios. Supabase concede por defecto ALL a anon y authenticated en
-- public: aquí se recortan al mínimo. RLS sigue aplicando encima.
-- -----------------------------------------------------------------------------

-- anon: nada sobre tablas; solo la vista previa de invitaciones.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from public, anon;

-- authenticated: ejecutar las RPC públicas.
grant execute on all functions in schema public to authenticated;
grant execute on function public.get_invitation_preview(text) to anon;

-- Funciones privadas: solo las que usan las políticas RLS.
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.member_orgs(),
  private.orgs_with_permission(text),
  private.has_permission(uuid, text),
  private.is_member(uuid),
  private.accessible_warehouses(),
  private.accessible_branches(),
  private.can_access_warehouse(uuid),
  private.is_platform_admin(),
  private.colleague_user_ids(),
  private.try_uuid(text),
  private.storage_can(text, text, text),
  private.storage_document_permission(text, text),
  -- usadas por triggers SECURITY INVOKER (validaciones):
  private.fail(text, text),
  private.add_business_days(timestamptz, int)
to authenticated;

-- Tablas que SOLO se escriben mediante RPC o triggers.
revoke insert, update, delete on
  public.organizations,
  public.permissions,
  public.platform_admins,
  public.organization_members,
  public.member_branches,
  public.invitations,
  public.audit_logs,
  public.notifications,
  public.document_sequences,
  public.inventory_balances,
  public.inventory_movements,
  public.stock_transfers,
  public.stock_transfer_items,
  public.stock_counts,
  public.purchase_receipts,
  public.purchase_receipt_items,
  public.sales_returns,
  public.sales_return_items
from authenticated;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- Excepciones puntuales por columna.
grant update (name, legal_name, tax_id, logo_path, currency, timezone, locale) on public.organizations to authenticated;
revoke update on public.organization_settings from authenticated;
grant update (enabled_modules, allow_negative_stock, default_tax_rate, low_stock_alerts, expiry_alert_days,
              suspicious_adjustment_value, session_timeout_minutes, data_controller_name,
              data_controller_contact, data_retention_months)
  on public.organization_settings to authenticated;
revoke insert, delete on public.organization_settings from authenticated;

revoke update on public.stock_count_items from authenticated;
revoke insert, delete on public.stock_count_items from authenticated;
grant update (counted_qty) on public.stock_count_items to authenticated;

-- Perfiles: email y teléfono no son legibles por columna para colegas.
revoke select, insert, delete on public.user_profiles from authenticated;
revoke update on public.user_profiles from authenticated;
grant select (id, full_name, avatar_path, created_at) on public.user_profiles to authenticated;
grant update (full_name, phone, avatar_path, default_organization_id) on public.user_profiles to authenticated;

-- Datos propios del perfil (incluye email y teléfono).
create or replace function public.get_my_profile()
returns table (id uuid, email text, full_name text, phone text, avatar_path text,
               default_organization_id uuid, last_seen_at timestamptz, is_platform_admin boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.email, p.full_name, p.phone, p.avatar_path, p.default_organization_id, p.last_seen_at,
         private.is_platform_admin()
  from public.user_profiles p where p.id = (select auth.uid());
$$;
revoke execute on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- service_role (scripts de servidor y Edge Functions) conserva sus permisos
-- por defecto, pero el trigger de saldos también lo obliga a usar movimientos.
