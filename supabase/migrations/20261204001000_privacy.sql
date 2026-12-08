-- =============================================================================
-- 1000 · Privacidad y protección de datos personales (Ley 25.326)
--   * Registro de aceptación de políticas.
--   * Solicitudes de derechos (acceso, rectificación, actualización,
--     supresión, confidencialidad) con plazos legales.
--   * Exportación de los propios datos y anonimización de clientes.
-- La implementación técnica no reemplaza la revisión legal: ver docs/privacidad.md.
-- =============================================================================

create table public.policy_acceptances (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  document_key      text not null check (document_key in ('privacy_policy', 'terms')),
  document_version  text not null check (document_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  accepted_at       timestamptz not null default now(),
  unique (user_id, document_key, document_version)
);
alter table public.policy_acceptances enable row level security;
create policy policy_acceptances_select on public.policy_acceptances for select to authenticated
  using (user_id = (select auth.uid()));
create policy policy_acceptances_insert on public.policy_acceptances for insert to authenticated
  with check (user_id = (select auth.uid()));

create table public.data_subject_requests (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  number               text,
  subject_type         text not null check (subject_type in ('customer', 'supplier_contact', 'employee', 'user', 'other')),
  subject_name         text not null check (char_length(btrim(subject_name)) between 2 and 160),
  subject_email        text check (char_length(subject_email) <= 254),
  subject_reference_id uuid,
  request_type         public.dsr_type not null,
  status               public.dsr_status not null default 'received',
  details              text check (char_length(details) <= 4000),
  received_at          timestamptz not null default now(),
  due_at               timestamptz not null,
  resolved_at          timestamptz,
  resolution_notes     text check (char_length(resolution_notes) <= 4000),
  handled_by           uuid references auth.users (id) on delete set null,
  created_by           uuid default auth.uid() references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, number)
);
create index data_subject_requests_org_status_idx on public.data_subject_requests (organization_id, status, due_at);

-- Plazos de la Ley 25.326: acceso 10 días corridos (art. 14);
-- rectificación, actualización y supresión 5 días hábiles (art. 16).
create or replace function private.dsr_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.due_at := case
      when new.request_type = 'access' then new.received_at + interval '10 days'
      else private.add_business_days(new.received_at, 5) end;
  end if;
  if new.status in ('completed', 'rejected') and new.resolved_at is null then
    new.resolved_at := now();
    new.handled_by := coalesce(new.handled_by, (select auth.uid()));
  end if;
  return new;
end;
$$;
create trigger data_subject_requests_defaults before insert or update on public.data_subject_requests
  for each row execute function private.dsr_defaults();
create trigger data_subject_requests_number before insert on public.data_subject_requests
  for each row execute function private.assign_document_number('dsr', 'DP');
create trigger data_subject_requests_updated_at before update on public.data_subject_requests
  for each row execute function private.set_updated_at();
create trigger data_subject_requests_audit after insert or update on public.data_subject_requests
  for each row execute function private.audit_row();

alter table public.data_subject_requests enable row level security;
-- Responsables de privacidad: gestión completa.
create policy dsr_select_managers on public.data_subject_requests for select to authenticated
  using (organization_id in (select private.orgs_with_permission('privacy.manage')));
create policy dsr_insert_managers on public.data_subject_requests for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('privacy.manage')));
create policy dsr_update_managers on public.data_subject_requests for update to authenticated
  using (organization_id in (select private.orgs_with_permission('privacy.manage')))
  with check (organization_id in (select private.orgs_with_permission('privacy.manage')));
-- Cualquier miembro puede ejercer sus propios derechos y ver sus solicitudes.
create policy dsr_select_own on public.data_subject_requests for select to authenticated
  using (created_by = (select auth.uid()) and subject_type = 'user');
create policy dsr_insert_own on public.data_subject_requests for insert to authenticated
  with check (
    organization_id in (select private.member_orgs())
    and subject_type = 'user'
    and created_by = (select auth.uid())
    and subject_reference_id = (select auth.uid())
    and status = 'received'
  );

-- Derecho de acceso: el usuario descarga sus propios datos.
create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'generated_at', now(),
    'profile', (select to_jsonb(p) - 'avatar_path' from public.user_profiles p where p.id = (select auth.uid())),
    'memberships', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'organization', o.name, 'role', r.name, 'status', m.status,
        'job_title', m.job_title, 'since', m.created_at, 'last_access_at', m.last_access_at)), '[]'::jsonb)
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
      join public.roles r on r.id = m.role_id
      where m.user_id = (select auth.uid())),
    'policy_acceptances', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'document', a.document_key, 'version', a.document_version, 'accepted_at', a.accepted_at)), '[]'::jsonb)
      from public.policy_acceptances a where a.user_id = (select auth.uid())),
    'data_requests', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'number', d.number, 'type', d.request_type, 'status', d.status, 'received_at', d.received_at)), '[]'::jsonb)
      from public.data_subject_requests d where d.created_by = (select auth.uid()) and d.subject_type = 'user')
  );
$$;

-- Supresión de datos de un cliente: se anonimizan sus datos personales y se
-- conservan las operaciones comerciales (obligaciones legales de conservación).
create or replace function public.anonymize_customer(p_customer_id uuid, p_request_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.customers;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found then
    perform private.fail('not_found', 'El cliente no existe.');
  end if;
  perform private.require_permission(v_customer.organization_id, 'privacy.manage');
  if v_customer.anonymized_at is not null then
    perform private.fail('already_anonymized', 'El cliente ya fue anonimizado.');
  end if;

  update public.customers
     set name = 'Cliente anonimizado ' || left(id::text, 8),
         legal_name = null, tax_id = null, email = null, phone = null,
         address = null, notes = null, status = 'inactive',
         anonymized_at = now()
   where id = v_customer.id;
  delete from public.customer_contacts where customer_id = v_customer.id;
  update public.customer_interactions set body = null where customer_id = v_customer.id;

  if p_request_id is not null then
    update public.data_subject_requests
       set status = 'completed', resolution_notes = coalesce(resolution_notes, 'Datos anonimizados.')
     where id = p_request_id and organization_id = v_customer.organization_id;
  end if;
  perform private.audit_event(v_customer.organization_id, 'customer', v_customer.id::text,
    'Datos personales del cliente anonimizados');
end;
$$;
