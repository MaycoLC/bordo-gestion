-- =============================================================================
-- 2200 · Privilegios de ejecución cerrados por defecto
--
-- PostgreSQL concede EXECUTE a PUBLIC sobre toda función nueva. El ajuste de
-- la migración 1200 ("in schema public") solo agrega o quita privilegios por
-- esquema: no puede quitar el EXECUTE global de PUBLIC. Por eso funciones
-- privadas creadas después (p. ej. private.load_demo_data) quedaban
-- ejecutables por authenticated. No era explotable por la API (el esquema
-- private no se expone en PostgREST), pero rompe el mínimo privilegio.
--
-- 1) Default global: las funciones que cree el rol de migraciones ya no se
--    conceden a PUBLIC. En public, Supabase sigue concediendo EXECUTE a
--    authenticated por esquema (anon ya fue retirado en 1200).
-- 2) Se rehace la lista blanca de funciones privadas usadas por políticas RLS
--    y por triggers SECURITY INVOKER. El resto queda solo para el dueño
--    (las llaman funciones SECURITY DEFINER o triggers).
-- =============================================================================

alter default privileges revoke execute on functions from public;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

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
  private.fail(text, text),
  private.add_business_days(timestamptz, int)
to authenticated;

-- En public: nada para PUBLIC ni anon salvo la vista previa de invitaciones.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.get_invitation_preview(text) to anon;
-- purge_demo_organization sigue siendo exclusiva de service_role (migración 2100).
