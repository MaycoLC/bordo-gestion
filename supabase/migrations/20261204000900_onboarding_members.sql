-- =============================================================================
-- 0900 · Alta de organizaciones, sesión, miembros e invitaciones
-- =============================================================================

-- Datos iniciales de una organización nueva.
create or replace function private.bootstrap_organization(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
begin
  insert into public.organization_settings (organization_id) values (p_org)
  on conflict (organization_id) do nothing;

  insert into public.roles (organization_id, key, name, description, is_system)
  select p_org, t.key, t.name, t.description, true from private.role_templates t
  order by t.sort_order;

  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_org, r.id, unnest(t.permissions)
  from public.roles r join private.role_templates t on t.key = r.key
  where r.organization_id = p_org;

  insert into public.branches (organization_id, name, code)
  values (p_org, 'Casa central', 'CC') returning id into v_branch;
  insert into public.warehouses (organization_id, branch_id, name, code)
  values (p_org, v_branch, 'Depósito principal', 'DEP1');

  insert into public.units_of_measure (organization_id, code, name, allows_decimals) values
    (p_org, 'UN', 'Unidad', false),
    (p_org, 'KG', 'Kilogramo', true),
    (p_org, 'LT', 'Litro', true),
    (p_org, 'M', 'Metro', true),
    (p_org, 'CJ', 'Caja', false);

  insert into public.finance_categories (organization_id, kind, name, is_operating) values
    (p_org, 'income', 'Ventas', true),
    (p_org, 'income', 'Otros ingresos', false),
    (p_org, 'expense', 'Compras de mercadería', true),
    (p_org, 'expense', 'Sueldos y cargas', true),
    (p_org, 'expense', 'Alquiler', true),
    (p_org, 'expense', 'Servicios', true),
    (p_org, 'expense', 'Logística y fletes', true),
    (p_org, 'expense', 'Impuestos y tasas', true),
    (p_org, 'expense', 'Otros gastos', false);
end;
$$;

create or replace function public.create_organization(
  p_name text,
  p_legal_name text default null,
  p_tax_id text default null,
  p_currency text default 'ARS',
  p_timezone text default 'America/Argentina/Buenos_Aires',
  p_is_demo boolean default false
)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_org public.organizations;
  v_admin_role uuid;
begin
  if v_user is null then
    perform private.fail('auth_required', 'Necesitás iniciar sesión.');
  end if;
  -- Límite anti abuso: hasta 5 organizaciones nuevas por usuario por día.
  if (select count(*) from public.organizations
      where created_by = v_user and created_at > now() - interval '1 day') >= 5 then
    perform private.fail('rate_limited', 'Alcanzaste el límite de organizaciones nuevas por hoy.');
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 2 then
    perform private.fail('invalid_name', 'Ingresá el nombre de la organización.');
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    perform private.fail('invalid_timezone', 'Zona horaria inválida.');
  end if;

  insert into public.organizations (name, legal_name, tax_id, currency, timezone, is_demo, created_by)
  values (btrim(p_name), nullif(btrim(p_legal_name), ''), nullif(btrim(p_tax_id), ''),
          upper(coalesce(p_currency, 'ARS')), p_timezone, coalesce(p_is_demo, false), v_user)
  returning * into v_org;

  perform private.bootstrap_organization(v_org.id);

  select id into v_admin_role from public.roles where organization_id = v_org.id and key = 'admin';
  insert into public.organization_members (organization_id, user_id, role_id, all_branches)
  values (v_org.id, v_user, v_admin_role, true);

  update public.user_profiles set default_organization_id = v_org.id
   where id = v_user and default_organization_id is null;
  return v_org;
end;
$$;

-- Organizaciones del usuario con su rol (para el selector de organización).
create or replace function public.get_my_organizations()
returns table (
  organization_id uuid,
  name text,
  logo_path text,
  is_demo boolean,
  role_key text,
  role_name text,
  currency text,
  timezone text,
  locale text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.name, o.logo_path, o.is_demo, r.key, r.name, o.currency::text, o.timezone, o.locale
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  join public.roles r on r.id = m.role_id
  where m.user_id = (select auth.uid())
    and m.status = 'active' and o.status = 'active' and o.deleted_at is null
  order by o.is_demo, o.name;
$$;

-- Permisos efectivos del usuario en una organización (para la interfaz;
-- la autorización real la aplican RLS y las RPC).
create or replace function public.get_my_permissions(p_organization_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(rp.permission_key order by rp.permission_key), '{}')
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.organization_id = p_organization_id
    and m.user_id = (select auth.uid())
    and m.status = 'active' and o.status = 'active' and o.deleted_at is null;
$$;

create or replace function public.touch_last_access(p_organization_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.organization_members
     set last_access_at = now()
   where organization_id = p_organization_id and user_id = (select auth.uid())
     and (last_access_at is null or last_access_at < now() - interval '5 minutes');
  update public.user_profiles
     set last_seen_at = now()
   where id = (select auth.uid())
     and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
$$;

-- Listado de miembros con email (dato personal: solo con users.read).
create or replace function public.get_organization_members(p_organization_id uuid)
returns table (
  member_id uuid,
  user_id uuid,
  full_name text,
  email text,
  role_id uuid,
  role_name text,
  status public.member_status,
  all_branches boolean,
  branch_ids uuid[],
  job_title text,
  last_access_at timestamptz,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_organization_id, 'users.read');
  return query
  select m.id, m.user_id, p.full_name, p.email, m.role_id, r.name, m.status, m.all_branches,
         coalesce((select array_agg(mb.branch_id) from public.member_branches mb where mb.member_id = m.id), '{}'),
         m.job_title, m.last_access_at, m.created_at
  from public.organization_members m
  join public.user_profiles p on p.id = m.user_id
  join public.roles r on r.id = m.role_id
  where m.organization_id = p_organization_id
  order by m.status, p.full_name nulls last, p.email;
end;
$$;

create or replace function public.update_member(
  p_member_id uuid,
  p_role_id uuid,
  p_status public.member_status,
  p_all_branches boolean,
  p_branch_ids uuid[] default '{}',
  p_job_title text default null
)
returns public.organization_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.organization_members;
  v_admin_role uuid;
begin
  select * into v_member from public.organization_members where id = p_member_id for update;
  if not found then
    perform private.fail('not_found', 'El usuario no pertenece a la organización.');
  end if;
  perform private.require_permission(v_member.organization_id, 'users.manage');

  if v_member.user_id = (select auth.uid()) and (p_status <> 'active' or p_role_id <> v_member.role_id) then
    perform private.fail('self_change', 'No podés cambiar tu propio rol ni suspenderte.');
  end if;

  select id into v_admin_role from public.roles where organization_id = v_member.organization_id and key = 'admin';
  if v_member.role_id = v_admin_role and (p_role_id <> v_admin_role or p_status <> 'active')
     and (select count(*) from public.organization_members
          where organization_id = v_member.organization_id and role_id = v_admin_role and status = 'active') <= 1 then
    perform private.fail('last_admin', 'La organización necesita al menos un administrador activo.');
  end if;

  if not coalesce(p_all_branches, true) and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    perform private.fail('branches_required', 'Asigná al menos una sucursal o habilitá todas.');
  end if;

  update public.organization_members
     set role_id = p_role_id,
         status = p_status,
         all_branches = coalesce(p_all_branches, true),
         job_title = nullif(btrim(p_job_title), '')
   where id = v_member.id
   returning * into v_member;

  delete from public.member_branches where member_id = v_member.id;
  if not v_member.all_branches then
    insert into public.member_branches (organization_id, member_id, branch_id)
    select v_member.organization_id, v_member.id, b from unnest(p_branch_ids) b;
  end if;

  perform private.notify(v_member.organization_id, 'important_change', 'info',
    'Cambio en un usuario', 'Se actualizaron el rol, el estado o las sucursales de un usuario.',
    '/usuarios', 'users.manage', null, 'organization_member', v_member.id, null);
  return v_member;
end;
$$;

-- -----------------------------------------------------------------------------
-- Invitaciones: token aleatorio de un solo uso; en la base se guarda su hash.
-- -----------------------------------------------------------------------------
create or replace function public.create_invitation(
  p_organization_id uuid,
  p_email text,
  p_role_id uuid,
  p_all_branches boolean default true,
  p_branch_ids uuid[] default '{}'
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_email text := lower(btrim(p_email));
  v_inv public.invitations;
begin
  perform private.require_permission(p_organization_id, 'users.manage');
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform private.fail('invalid_email', 'Ingresá un email válido.');
  end if;
  if exists (
    select 1 from public.organization_members m join public.user_profiles p on p.id = m.user_id
    where m.organization_id = p_organization_id and p.email = v_email
  ) then
    perform private.fail('already_member', 'Esa persona ya es parte de la organización.');
  end if;
  if (select count(*) from public.invitations
      where organization_id = p_organization_id and created_at > now() - interval '1 hour') >= 30 then
    perform private.fail('rate_limited', 'Demasiadas invitaciones en la última hora. Probá más tarde.');
  end if;

  -- Reemplaza una invitación pendiente al mismo email.
  update public.invitations set revoked_at = now()
   where organization_id = p_organization_id and lower(email) = v_email
     and accepted_at is null and revoked_at is null;

  insert into public.invitations (organization_id, email, role_id, all_branches, branch_ids, token_hash, invited_by)
  values (p_organization_id, v_email, p_role_id, coalesce(p_all_branches, true), coalesce(p_branch_ids, '{}'),
          encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), (select auth.uid()))
  returning * into v_inv;

  return query select v_inv.id, v_token, v_inv.expires_at;
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.invitations where id = p_invitation_id;
  if v_org is null then
    perform private.fail('not_found', 'La invitación no existe.');
  end if;
  perform private.require_permission(v_org, 'users.manage');
  update public.invitations set revoked_at = now()
   where id = p_invitation_id and accepted_at is null and revoked_at is null;
end;
$$;

-- Vista previa pública mínima de una invitación (solo nombre de la
-- organización y rol): sirve para la pantalla de aceptación.
create or replace function public.get_invitation_preview(p_token text)
returns table (organization_name text, role_name text, email_hint text, expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, r.name,
         left(i.email, 2) || '•••@' || split_part(i.email, '@', 2),
         i.expires_at
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  join public.roles r on r.id = i.role_id
  where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
    and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt()) ->> 'email', ''));
  v_inv public.invitations;
  v_member uuid;
begin
  if v_user is null then
    perform private.fail('auth_required', 'Iniciá sesión para aceptar la invitación.');
  end if;
  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  for update;
  if not found or v_inv.revoked_at is not null or v_inv.accepted_at is not null or v_inv.expires_at <= now() then
    perform private.fail('invalid_invitation', 'La invitación no es válida o ya venció.');
  end if;
  if lower(v_inv.email) <> v_email then
    perform private.fail('email_mismatch', 'La invitación fue enviada a otro email. Iniciá sesión con esa cuenta.');
  end if;

  insert into public.organization_members (organization_id, user_id, role_id, all_branches, invited_by)
  values (v_inv.organization_id, v_user, v_inv.role_id, v_inv.all_branches, v_inv.invited_by)
  on conflict (organization_id, user_id) do nothing
  returning id into v_member;

  if v_member is not null and not v_inv.all_branches then
    insert into public.member_branches (organization_id, member_id, branch_id)
    select v_inv.organization_id, v_member, b from unnest(v_inv.branch_ids) b
    where exists (select 1 from public.branches br where br.id = b and br.organization_id = v_inv.organization_id);
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;
  update public.user_profiles set default_organization_id = coalesce(default_organization_id, v_inv.organization_id)
   where id = v_user;
  return v_inv.organization_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Superadministración de plataforma: solo metadatos y estado, nunca datos
-- de negocio de las organizaciones.
-- -----------------------------------------------------------------------------
create or replace function public.platform_set_organization_status(
  p_organization_id uuid, p_status public.organization_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    perform private.fail('forbidden', 'Solo un superadministrador de plataforma puede hacer esto.');
  end if;
  update public.organizations set status = p_status where id = p_organization_id;
end;
$$;
