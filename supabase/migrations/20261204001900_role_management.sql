-- =============================================================================
-- 1900 · Gestión de roles sin escalada de privilegios
--
-- 1) Los roles y sus permisos se crean y editan solo por RPC: la operación es
--    atómica (nombre + permisos en una transacción) y queda auditada.
-- 2) Nadie puede otorgar permisos que no tiene: ni agregándolos a un rol, ni
--    invitando o asignando a alguien un rol con permisos que excede los propios.
-- 3) Nadie puede modificar a un usuario cuyo rol tiene permisos que él no tiene
--    (por ejemplo, un gerente con users.manage no puede suspender a un admin).
-- El rol Administrador del sistema sigue bloqueado (siempre tiene todo).
-- =============================================================================

-- ¿El rol tiene algún permiso que quien llama no tiene en esa organización?
create or replace function private.role_exceeds_caller(p_org uuid, p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = p_role_id
      and not private.has_permission(p_org, rp.permission_key)
  );
$$;

-- -----------------------------------------------------------------------------
-- Alta y edición de roles
-- -----------------------------------------------------------------------------
create or replace function public.save_role(
  p_organization_id uuid,
  p_name text,
  p_description text,
  p_permissions text[],
  p_role_id uuid default null
)
returns public.roles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.roles;
  v_bad text;
  v_key text;
  v_perms text[] := array(select distinct k from unnest(coalesce(p_permissions, '{}')) k where k is not null);
begin
  perform private.require_permission(p_organization_id, 'users.manage');

  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 then
    perform private.fail('invalid_name', 'El nombre del rol debe tener entre 2 y 60 caracteres.');
  end if;

  select k into v_bad from unnest(v_perms) k where k not in (select key from public.permissions) limit 1;
  if v_bad is not null then
    perform private.fail('invalid_permission', format('Permiso desconocido: %s.', v_bad));
  end if;

  select k into v_bad from unnest(v_perms) k where not private.has_permission(p_organization_id, k) limit 1;
  if v_bad is not null then
    perform private.fail('cannot_grant', format('No podés otorgar un permiso que no tenés (%s).', v_bad));
  end if;

  if p_role_id is null then
    v_key := left(regexp_replace(lower(private.unaccent_basic(btrim(p_name))), '[^a-z0-9]+', '_', 'g'), 30);
    v_key := trim(both '_' from v_key);
    if char_length(v_key) < 2 then
      v_key := 'rol';
    end if;
    v_key := v_key || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    insert into public.roles (organization_id, key, name, description, is_system)
    values (p_organization_id, v_key, btrim(p_name), nullif(btrim(p_description), ''), false)
    returning * into v_role;
  else
    select * into v_role from public.roles
     where id = p_role_id and organization_id = p_organization_id
     for update;
    if not found then
      perform private.fail('not_found', 'El rol no existe.');
    end if;
    if v_role.is_system and v_role.key = 'admin' then
      perform private.fail('admin_role_locked', 'El rol Administrador conserva todos los permisos.');
    end if;
    if private.role_exceeds_caller(p_organization_id, v_role.id) then
      perform private.fail('cannot_grant', 'No podés modificar un rol que tiene permisos que vos no tenés.');
    end if;
    update public.roles
       set name = btrim(p_name), description = nullif(btrim(p_description), '')
     where id = v_role.id
     returning * into v_role;
    delete from public.role_permissions
     where role_id = v_role.id and not (permission_key = any (v_perms));
  end if;

  insert into public.role_permissions (organization_id, role_id, permission_key)
  select p_organization_id, v_role.id, k from unnest(v_perms) k
  on conflict (role_id, permission_key) do nothing;

  if p_role_id is not null then
    perform private.notify(p_organization_id, 'important_change', 'info',
      'Cambio en permisos', format('Se actualizaron los permisos del rol %s.', v_role.name),
      '/usuarios/roles', 'users.manage', null, 'role', v_role.id, null);
  end if;
  return v_role;
end;
$$;

-- Normalización mínima de acentos para generar la clave interna del rol.
create or replace function private.unaccent_basic(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(p_text, 'áéíóúüñÁÉÍÓÚÜÑàèìòùÀÈÌÒÙ', 'aeiouunAEIOUUNaeiouAEIOU');
$$;

-- Baja de un rol: solo roles propios (no del sistema), sin usuarios asignados
-- y sin permisos por encima de los de quien lo borra.
create or replace function public.delete_role(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.roles;
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if not found then
    perform private.fail('not_found', 'El rol no existe.');
  end if;
  perform private.require_permission(v_role.organization_id, 'users.manage');
  if v_role.is_system then
    perform private.fail('system_role_locked', 'Los roles del sistema no se pueden eliminar.');
  end if;
  if private.role_exceeds_caller(v_role.organization_id, v_role.id) then
    perform private.fail('cannot_grant', 'No podés eliminar un rol que tiene permisos que vos no tenés.');
  end if;
  if exists (select 1 from public.organization_members where role_id = v_role.id) then
    perform private.fail('role_in_use', 'Hay usuarios con este rol. Asignales otro rol antes de eliminarlo.');
  end if;
  delete from public.roles where id = v_role.id;
end;
$$;

-- Las tablas quedan de solo lectura para la app: se escribe por las RPC.
revoke insert, update, delete on public.roles from authenticated;
revoke insert, update, delete on public.role_permissions from authenticated;
drop policy if exists roles_insert on public.roles;
drop policy if exists roles_update on public.roles;
drop policy if exists roles_delete on public.roles;
drop policy if exists role_permissions_insert on public.role_permissions;
drop policy if exists role_permissions_delete on public.role_permissions;

-- -----------------------------------------------------------------------------
-- Usuarios e invitaciones con la misma regla anti-escalada
-- -----------------------------------------------------------------------------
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

  if not exists (select 1 from public.roles where id = p_role_id and organization_id = v_member.organization_id) then
    perform private.fail('not_found', 'El rol no existe.');
  end if;

  if private.role_exceeds_caller(v_member.organization_id, v_member.role_id)
     or private.role_exceeds_caller(v_member.organization_id, p_role_id) then
    perform private.fail('cannot_grant', 'No podés modificar a un usuario ni asignar un rol con permisos que vos no tenés.');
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
  if not exists (select 1 from public.roles where id = p_role_id and organization_id = p_organization_id) then
    perform private.fail('not_found', 'El rol no existe.');
  end if;
  if private.role_exceeds_caller(p_organization_id, p_role_id) then
    perform private.fail('cannot_grant', 'No podés invitar con un rol que tiene permisos que vos no tenés.');
  end if;
  if not coalesce(p_all_branches, true) and coalesce(array_length(p_branch_ids, 1), 0) = 0 then
    perform private.fail('branches_required', 'Asigná al menos una sucursal o habilitá todas.');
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

revoke all on function private.role_exceeds_caller(uuid, uuid) from public, anon, authenticated;
revoke all on function private.unaccent_basic(text) from public, anon, authenticated;
revoke execute on function public.save_role(uuid, text, text, text[], uuid) from public, anon;
revoke execute on function public.delete_role(uuid) from public, anon;
grant execute on function public.save_role(uuid, text, text, text[], uuid) to authenticated;
grant execute on function public.delete_role(uuid) to authenticated;
