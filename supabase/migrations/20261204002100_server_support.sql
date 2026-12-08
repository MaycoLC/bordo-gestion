-- =============================================================================
-- 2100 · Soporte para procesos de servidor (service_role)
--   * Edge Function send-invitation: registra el envío del email para que
--     una invitación no pueda usarse para mandar correos repetidos.
--   * Script scripts/demo/remove-demo.mjs: borra organizaciones de
--     demostración completas. Solo service_role; nunca desde el navegador.
-- =============================================================================

alter table public.invitations add column if not exists email_sent_at timestamptz;
comment on column public.invitations.email_sent_at is
  'Momento en que la Edge Function send-invitation envió el email. Se envía una sola vez por invitación.';

create or replace function public.purge_demo_organization(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.organizations where id = p_organization_id and is_demo) then
    perform private.fail('not_demo', 'Solo se pueden borrar organizaciones de demostración.');
  end if;
  perform set_config('app.purge_org', 'on', true);
  delete from public.organizations where id = p_organization_id;
  perform set_config('app.purge_org', 'off', true);
end;
$$;

revoke execute on function public.purge_demo_organization(uuid) from public, anon, authenticated;
grant execute on function public.purge_demo_organization(uuid) to service_role;
