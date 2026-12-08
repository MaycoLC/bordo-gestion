-- =============================================================================
-- 0300 · Auditoría, notificaciones y numeración de documentos
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Registro de auditoría (inmutable)
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id               bigint generated always as identity primary key,
  organization_id  uuid references public.organizations (id) on delete cascade,
  actor_id         uuid references auth.users (id) on delete set null,
  action           text not null check (action in ('insert', 'update', 'delete', 'rpc')),
  entity_type      text not null,
  entity_id        text,
  summary          text check (char_length(summary) <= 300),
  changes          jsonb,
  created_at       timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

-- Campos con datos personales o secretos: se registra que cambiaron, no su valor.
create or replace function private.audit_redact(p_row jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(
    e.key,
    case when e.key = any (array['token_hash','email','phone','tax_id','address','subject_email',
                                 'subject_name','contact_name','legal_name'])
              and e.value <> 'null'::jsonb
         then to_jsonb('[redactado]'::text)
         else e.value end
  ), '{}'::jsonb)
  from jsonb_each(p_row) e
  where e.key not in ('created_at', 'updated_at') and e.value <> 'null'::jsonb;
$$;

create or replace function private.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_changes jsonb;
  v_org uuid;
begin
  if current_setting('app.purge_org', true) = 'on' then
    return coalesce(new, old);
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k.key, jsonb_build_object(
             'old', private.audit_redact(jsonb_build_object(k.key, v_old -> k.key)) -> k.key,
             'new', private.audit_redact(jsonb_build_object(k.key, v_new -> k.key)) -> k.key))
      into v_changes
      from jsonb_object_keys(v_new) as k(key)
     where k.key not in ('updated_at', 'last_movement_at', 'last_access_at', 'last_seen_at')
       and (v_new -> k.key) is distinct from (v_old -> k.key);
    if v_changes is null then
      return new;
    end if;
  else
    v_changes := private.audit_redact(v_row);
  end if;

  v_org := case when tg_table_name = 'organizations'
                then (v_row ->> 'id')::uuid
                else (v_row ->> 'organization_id')::uuid end;

  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, changes)
  values (
    v_org,
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'role_id', v_row ->> 'organization_id'),
    v_changes
  );
  return coalesce(new, old);
end;
$$;

-- Registro explícito desde RPC (acciones de negocio con nombre propio).
create or replace function private.audit_event(
  p_org uuid, p_entity_type text, p_entity_id text, p_summary text, p_changes jsonb default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (organization_id, actor_id, action, entity_type, entity_id, summary, changes)
  values (p_org, (select auth.uid()), 'rpc', p_entity_type, p_entity_id, left(p_summary, 300), p_changes);
$$;

-- Inmutabilidad: nadie modifica ni borra auditoría ni movimientos,
-- salvo el borrado completo de una organización de demostración.
create or replace function private.block_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('app.purge_org', true) = 'on' then
    return coalesce(new, old);
  end if;
  raise exception using
    errcode = 'P0001',
    message = format('Los registros de %s son inmutables.', tg_table_name),
    hint = 'immutable';
end;
$$;

create trigger audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function private.block_mutation();

alter table public.audit_logs enable row level security;
create policy audit_logs_select on public.audit_logs for select to authenticated
  using (organization_id in (select private.orgs_with_permission('audit.read')));

-- Auditoría de las tablas creadas en 0200
create trigger organizations_audit after insert or update or delete on public.organizations
  for each row execute function private.audit_row();
create trigger organization_settings_audit after update on public.organization_settings
  for each row execute function private.audit_row();
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function private.audit_row();
create trigger role_permissions_audit after insert or delete on public.role_permissions
  for each row execute function private.audit_row();
create trigger organization_members_audit after insert or update or delete on public.organization_members
  for each row execute function private.audit_row();
create trigger invitations_audit after insert or update on public.invitations
  for each row execute function private.audit_row();
create trigger branches_audit after insert or update on public.branches
  for each row execute function private.audit_row();
create trigger warehouses_audit after insert or update on public.warehouses
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- Notificaciones internas
--   recipient_id      → para una persona concreta
--   audience_permission → para todos los que tienen ese permiso
-- -----------------------------------------------------------------------------
create table public.notifications (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references public.organizations (id) on delete cascade,
  recipient_id         uuid references auth.users (id) on delete cascade,
  audience_permission  text references public.permissions (key),
  kind                 text not null check (kind in (
                         'low_stock', 'out_of_stock', 'pending_order', 'pending_purchase', 'expiry',
                         'important_change', 'suspicious_activity', 'system_error', 'info')),
  severity             public.notification_severity not null default 'info',
  title                text not null check (char_length(title) <= 160),
  body                 text check (char_length(body) <= 1000),
  link                 text check (link ~ '^/[A-Za-z0-9/_?=&%.-]*$'),
  entity_type          text,
  entity_id            uuid,
  dedupe_key           text,
  resolved_at          timestamptz,
  created_at           timestamptz not null default now(),
  check (recipient_id is not null or audience_permission is not null)
);
create index notifications_org_created_idx on public.notifications (organization_id, created_at desc);
create index notifications_recipient_idx on public.notifications (recipient_id) where recipient_id is not null;
create unique index notifications_dedupe_uq on public.notifications (organization_id, dedupe_key)
  where dedupe_key is not null and resolved_at is null;

create table public.notification_reads (
  notification_id  uuid not null references public.notifications (id) on delete cascade,
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  read_at          timestamptz not null default now(),
  primary key (notification_id, user_id)
);

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated
  using (
    organization_id in (select private.member_orgs())
    and (
      recipient_id = (select auth.uid())
      or (recipient_id is null and private.has_permission(organization_id, audience_permission))
    )
  );

alter table public.notification_reads enable row level security;
create policy notification_reads_select on public.notification_reads for select to authenticated
  using (user_id = (select auth.uid()));
create policy notification_reads_insert on public.notification_reads for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.notifications n where n.id = notification_id)
  );
create policy notification_reads_delete on public.notification_reads for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.notify(
  p_org uuid,
  p_kind text,
  p_severity public.notification_severity,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_audience_permission text default null,
  p_recipient uuid default null,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('app.purge_org', true) = 'on' then
    return;
  end if;
  insert into public.notifications (
    organization_id, kind, severity, title, body, link, audience_permission,
    recipient_id, entity_type, entity_id, dedupe_key)
  values (
    p_org, p_kind, p_severity, left(p_title, 160), left(p_body, 1000), p_link,
    p_audience_permission, p_recipient, p_entity_type, p_entity_id, p_dedupe_key)
  on conflict (organization_id, dedupe_key) where dedupe_key is not null and resolved_at is null
  do nothing;
end;
$$;

create or replace function private.resolve_notification(p_org uuid, p_dedupe_key text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications
     set resolved_at = now()
   where organization_id = p_org and dedupe_key = p_dedupe_key and resolved_at is null;
$$;

create or replace function public.mark_all_notifications_read(p_organization_id uuid)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into public.notification_reads (notification_id, user_id)
  select n.id, (select auth.uid())
  from public.notifications n
  where n.organization_id = p_organization_id
    and not exists (
      select 1 from public.notification_reads r
      where r.notification_id = n.id and r.user_id = (select auth.uid())
    )
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Errores de la aplicación reportados por el cliente: se guardan saneados,
-- con deduplicación por hora para evitar abuso.
create or replace function public.report_client_error(
  p_organization_id uuid, p_message text, p_path text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message text := left(regexp_replace(coalesce(p_message, ''), '[[:cntrl:]]', ' ', 'g'), 300);
  v_path text := case when p_path ~ '^/[A-Za-z0-9/_-]*$' then left(p_path, 120) end;
begin
  if not private.is_member(p_organization_id) then
    return;
  end if;
  perform private.notify(
    p_organization_id, 'system_error', 'warning',
    'Error en la aplicación', v_message || coalesce(' (en ' || v_path || ')', ''), null,
    'settings.manage', null, null, null,
    'client_error:' || md5(v_message || coalesce(v_path, '')) || ':' || to_char(now(), 'YYYYMMDDHH24'));
end;
$$;

-- -----------------------------------------------------------------------------
-- Numeración correlativa por organización y tipo de documento
-- (segura ante concurrencia: el UPSERT bloquea la fila del contador).
-- -----------------------------------------------------------------------------
create table public.document_sequences (
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  doc_type         text not null,
  prefix           text not null,
  next_value       bigint not null default 1,
  primary key (organization_id, doc_type)
);
alter table public.document_sequences enable row level security;
create policy document_sequences_select on public.document_sequences for select to authenticated
  using (organization_id in (select private.member_orgs()));

create or replace function private.next_document_number(p_org uuid, p_doc_type text, p_prefix text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_value bigint;
  v_prefix text;
begin
  insert into public.document_sequences (organization_id, doc_type, prefix, next_value)
  values (p_org, p_doc_type, p_prefix, 2)
  on conflict (organization_id, doc_type)
  do update set next_value = public.document_sequences.next_value + 1
  returning next_value - 1, prefix into v_value, v_prefix;
  return v_prefix || '-' || lpad(v_value::text, 6, '0');
end;
$$;

create or replace function private.assign_document_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.number is null or btrim(new.number) = '' then
    new.number := private.next_document_number(new.organization_id, tg_argv[0], tg_argv[1]);
  end if;
  return new;
end;
$$;
