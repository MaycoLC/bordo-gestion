-- =============================================================================
-- 0200 · Organizaciones, usuarios, RBAC, sucursales y depósitos
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Organizaciones
-- -----------------------------------------------------------------------------
create table public.organizations (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 2 and 120),
  legal_name    text check (char_length(legal_name) <= 200),
  tax_id        text check (char_length(tax_id) <= 30),
  logo_path     text check (char_length(logo_path) <= 300),
  currency      char(3) not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  timezone      text not null default 'America/Argentina/Buenos_Aires' check (char_length(timezone) <= 60),
  locale        text not null default 'es-AR' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  country       char(2) not null default 'AR' check (country ~ '^[A-Z]{2}$'),
  is_demo       boolean not null default false,
  status        public.organization_status not null default 'active',
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
comment on column public.organizations.is_demo is 'Marca la organización como de DEMOSTRACIÓN. Sus datos son ficticios y se pueden borrar.';
create index organizations_created_by_idx on public.organizations (created_by);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();

create table public.organization_settings (
  organization_id            uuid primary key references public.organizations (id) on delete cascade,
  enabled_modules            text[] not null default array[
                               'dashboard','products','inventory','warehouses','purchases',
                               'sales','crm','finance','reports'],
  allow_negative_stock       boolean not null default false,
  default_tax_rate           numeric(5,2) not null default 21 check (default_tax_rate between 0 and 100),
  low_stock_alerts           boolean not null default true,
  expiry_alert_days          int not null default 30 check (expiry_alert_days between 0 and 365),
  suspicious_adjustment_value numeric(14,2) not null default 500000 check (suspicious_adjustment_value >= 0),
  session_timeout_minutes    int not null default 480 check (session_timeout_minutes between 5 and 1440),
  data_controller_name       text check (char_length(data_controller_name) <= 200),
  data_controller_contact    text check (char_length(data_controller_contact) <= 200),
  data_retention_months      int not null default 120 check (data_retention_months between 12 and 600),
  updated_at                 timestamptz not null default now(),
  constraint enabled_modules_valid check (
    enabled_modules <@ array['dashboard','products','inventory','warehouses','purchases',
                             'sales','crm','finance','reports']::text[]
  )
);
create trigger organization_settings_updated_at before update on public.organization_settings
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Perfiles de usuario (datos mínimos: nombre, email y teléfono opcional)
-- -----------------------------------------------------------------------------
create table public.user_profiles (
  id                       uuid primary key references auth.users (id) on delete cascade,
  email                    text not null,
  full_name                text check (char_length(full_name) <= 120),
  phone                    text check (char_length(phone) <= 40),
  avatar_path              text check (char_length(avatar_path) <= 300),
  default_organization_id  uuid references public.organizations (id) on delete set null,
  last_seen_at             timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create trigger user_profiles_updated_at before update on public.user_profiles
  for each row execute function private.set_updated_at();

-- Alta automática del perfil cuando se registra un usuario en Supabase Auth.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (id, email, full_name)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.user_profiles set email = lower(coalesce(new.email, '')) where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function private.handle_user_email_change();

-- -----------------------------------------------------------------------------
-- Superadministradores de plataforma (fuera de cualquier organización)
-- -----------------------------------------------------------------------------
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- RBAC: catálogo de permisos, roles por organización y su matriz
-- -----------------------------------------------------------------------------
create table public.permissions (
  key          text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  module       text not null,
  description  text not null,
  sort_order   int not null default 0
);

insert into public.permissions (key, module, description, sort_order) values
  ('dashboard.view',     'dashboard',  'Ver el panel principal', 10),
  ('products.read',      'products',   'Ver productos, categorías y marcas', 20),
  ('products.write',     'products',   'Crear y editar productos', 21),
  ('products.delete',    'products',   'Dar de baja productos', 22),
  ('inventory.read',     'inventory',  'Ver stock y movimientos', 30),
  ('inventory.move',     'inventory',  'Registrar entradas y salidas manuales', 31),
  ('inventory.adjust',   'inventory',  'Registrar ajustes y pérdidas', 32),
  ('inventory.transfer', 'inventory',  'Crear, despachar y recibir transferencias', 33),
  ('inventory.count',    'inventory',  'Realizar inventarios físicos', 34),
  ('warehouses.manage',  'warehouses', 'Administrar sucursales, depósitos y ubicaciones', 40),
  ('suppliers.read',     'purchases',  'Ver proveedores', 50),
  ('suppliers.write',    'purchases',  'Crear y editar proveedores', 51),
  ('purchases.read',     'purchases',  'Ver compras', 52),
  ('purchases.write',    'purchases',  'Crear y editar órdenes de compra', 53),
  ('purchases.approve',  'purchases',  'Emitir y cancelar órdenes de compra', 54),
  ('purchases.receive',  'purchases',  'Recibir mercadería', 55),
  ('customers.read',     'crm',        'Ver clientes', 60),
  ('customers.write',    'crm',        'Crear y editar clientes y su seguimiento', 61),
  ('sales.read',         'sales',      'Ver presupuestos y pedidos', 70),
  ('sales.write',        'sales',      'Crear, confirmar y entregar pedidos', 71),
  ('sales.return',       'sales',      'Registrar devoluciones y cambios', 72),
  ('finance.read',       'finance',    'Ver ingresos, egresos y márgenes', 80),
  ('finance.write',      'finance',    'Registrar ingresos y egresos', 81),
  ('reports.read',       'reports',    'Ver reportes', 90),
  ('reports.export',     'reports',    'Exportar reportes', 91),
  ('users.read',         'users',      'Ver usuarios de la organización', 100),
  ('users.manage',       'users',      'Invitar, suspender y asignar roles', 101),
  ('settings.manage',    'settings',   'Configurar la organización', 110),
  ('audit.read',         'settings',   'Ver el registro de auditoría', 111),
  ('privacy.manage',     'settings',   'Gestionar solicitudes de datos personales', 112);

create table public.roles (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  key              text not null check (key ~ '^[a-z0-9_]{2,40}$'),
  name             text not null check (char_length(btrim(name)) between 2 and 60),
  description      text check (char_length(description) <= 300),
  is_system        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, key),
  unique (organization_id, id)
);
create trigger roles_updated_at before update on public.roles
  for each row execute function private.set_updated_at();

create table public.role_permissions (
  organization_id  uuid not null,
  role_id          uuid not null,
  permission_key   text not null references public.permissions (key) on delete cascade,
  primary key (role_id, permission_key),
  foreign key (organization_id, role_id) references public.roles (organization_id, id) on delete cascade
);
create index role_permissions_org_idx on public.role_permissions (organization_id);

-- Plantillas de roles que se copian a cada organización nueva.
create table private.role_templates (
  key          text primary key,
  name         text not null,
  description  text not null,
  permissions  text[] not null,
  sort_order   int not null
);

insert into private.role_templates (key, name, description, permissions, sort_order) values
  ('admin', 'Administrador', 'Acceso total, incluidos usuarios, roles y configuración.',
    (select array_agg(key order by sort_order) from public.permissions), 1),
  ('manager', 'Gerente', 'Toda la operación y los reportes. Sin configuración ni gestión de roles.',
    array['dashboard.view','products.read','products.write','products.delete','inventory.read',
          'inventory.move','inventory.adjust','inventory.transfer','inventory.count','warehouses.manage',
          'suppliers.read','suppliers.write','purchases.read','purchases.write','purchases.approve',
          'purchases.receive','customers.read','customers.write','sales.read','sales.write','sales.return',
          'finance.read','finance.write','reports.read','reports.export','users.read','audit.read'], 2),
  ('warehouse', 'Encargado de depósito', 'Productos, stock, depósitos, transferencias, conteos y recepción.',
    array['dashboard.view','products.read','products.write','inventory.read','inventory.move',
          'inventory.adjust','inventory.transfer','inventory.count','warehouses.manage','suppliers.read',
          'purchases.read','purchases.receive','reports.read'], 3),
  ('buyer', 'Comprador', 'Proveedores y órdenes de compra.',
    array['dashboard.view','products.read','inventory.read','suppliers.read','suppliers.write',
          'purchases.read','purchases.write','reports.read'], 4),
  ('seller', 'Vendedor', 'Clientes, presupuestos, pedidos y devoluciones.',
    array['dashboard.view','products.read','inventory.read','customers.read','customers.write',
          'sales.read','sales.write','sales.return'], 5),
  ('operator', 'Operador', 'Entradas, salidas y conteos de inventario.',
    array['dashboard.view','products.read','inventory.read','inventory.move','inventory.count'], 6),
  ('viewer', 'Consulta', 'Solo lectura de la operación.',
    array['dashboard.view','products.read','inventory.read','suppliers.read','purchases.read',
          'customers.read','sales.read','reports.read'], 7);

-- -----------------------------------------------------------------------------
-- Sucursales, depósitos y ubicaciones
-- -----------------------------------------------------------------------------
create table public.branches (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  code             text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  address          text check (char_length(address) <= 200),
  city             text check (char_length(city) <= 100),
  province         text check (char_length(province) <= 100),
  phone            text check (char_length(phone) <= 40),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create unique index branches_code_uq on public.branches (organization_id, lower(code)) where deleted_at is null;
create trigger branches_updated_at before update on public.branches
  for each row execute function private.set_updated_at();

create table public.warehouses (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  branch_id        uuid not null,
  name             text not null check (char_length(btrim(name)) between 2 and 120),
  code             text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  address          text check (char_length(address) <= 200),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create unique index warehouses_code_uq on public.warehouses (organization_id, lower(code)) where deleted_at is null;
create index warehouses_branch_idx on public.warehouses (branch_id);
create trigger warehouses_updated_at before update on public.warehouses
  for each row execute function private.set_updated_at();

create table public.warehouse_locations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  warehouse_id     uuid not null,
  code             text not null check (code ~ '^[A-Za-z0-9._-]{1,30}$'),
  sector           text check (char_length(sector) <= 60),
  aisle            text check (char_length(aisle) <= 30),
  shelf            text check (char_length(shelf) <= 30),
  level            text check (char_length(level) <= 30),
  description      text check (char_length(description) <= 200),
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  unique (warehouse_id, id),
  foreign key (organization_id, warehouse_id) references public.warehouses (organization_id, id) on delete cascade
);
create unique index warehouse_locations_code_uq on public.warehouse_locations (warehouse_id, lower(code)) where deleted_at is null;
create trigger warehouse_locations_updated_at before update on public.warehouse_locations
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Miembros, sucursales asignadas e invitaciones
-- -----------------------------------------------------------------------------
create table public.organization_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  user_id          uuid not null references auth.users (id) on delete cascade,
  role_id          uuid not null,
  status           public.member_status not null default 'active',
  all_branches     boolean not null default true,
  job_title        text check (char_length(job_title) <= 80),
  invited_by       uuid references auth.users (id) on delete set null,
  last_access_at   timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, user_id),
  unique (organization_id, id),
  foreign key (organization_id, role_id) references public.roles (organization_id, id)
);
create index organization_members_user_idx on public.organization_members (user_id) where status = 'active';
create index organization_members_role_idx on public.organization_members (role_id);
create trigger organization_members_updated_at before update on public.organization_members
  for each row execute function private.set_updated_at();

create table public.member_branches (
  organization_id  uuid not null,
  member_id        uuid not null,
  branch_id        uuid not null,
  primary key (member_id, branch_id),
  foreign key (organization_id, member_id) references public.organization_members (organization_id, id) on delete cascade,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete cascade
);

create table public.invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  email            text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  role_id          uuid not null,
  all_branches     boolean not null default true,
  branch_ids       uuid[] not null default '{}',
  token_hash       text not null unique,
  expires_at       timestamptz not null default (now() + interval '7 days'),
  accepted_at      timestamptz,
  accepted_by      uuid references auth.users (id) on delete set null,
  revoked_at       timestamptz,
  invited_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (organization_id, role_id) references public.roles (organization_id, id) on delete cascade
);
create unique index invitations_pending_uq on public.invitations (organization_id, lower(email))
  where accepted_at is null and revoked_at is null;

-- -----------------------------------------------------------------------------
-- Funciones auxiliares de autorización (SECURITY DEFINER, esquema privado)
-- Se usan dentro de las políticas RLS con el patrón
--   organization_id in (select private.orgs_with_permission('x.y'))
-- que Postgres evalúa una sola vez por consulta (subplan no correlacionado).
-- -----------------------------------------------------------------------------
create or replace function private.member_orgs()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.status = 'active'
    and o.deleted_at is null;
$$;

create or replace function private.orgs_with_permission(p_permission text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.organization_id
  from public.organization_members m
  join public.organizations o on o.id = m.organization_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.status = 'active'
    and o.deleted_at is null
    and rp.permission_key = p_permission;
$$;

create or replace function private.has_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.orgs_with_permission(p_permission) as o(id) where o.id = p_org
  );
$$;

create or replace function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.member_orgs() as o(id) where o.id = p_org);
$$;

-- Depósitos a los que el usuario accede según sus sucursales asignadas.
create or replace function private.accessible_warehouses()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select w.id
  from public.warehouses w
  join public.organization_members m on m.organization_id = w.organization_id
  join public.organizations o on o.id = m.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and o.status = 'active'
    and o.deleted_at is null
    and (
      m.all_branches
      or exists (
        select 1 from public.member_branches mb
        where mb.member_id = m.id and mb.branch_id = w.branch_id
      )
    );
$$;

create or replace function private.can_access_warehouse(p_warehouse uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.accessible_warehouses() as w(id) where w.id = p_warehouse);
$$;

create or replace function private.accessible_branches()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.id
  from public.branches b
  join public.organization_members m on m.organization_id = b.organization_id
  where m.user_id = (select auth.uid())
    and m.status = 'active'
    and (
      m.all_branches
      or exists (select 1 from public.member_branches mb where mb.member_id = m.id and mb.branch_id = b.id)
    );
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

-- Exige un permiso o lanza un error de negocio. Para usar dentro de RPC.
create or replace function private.require_permission(p_org uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    perform private.fail('auth_required', 'Necesitás iniciar sesión.');
  end if;
  if not private.has_permission(p_org, p_permission) then
    perform private.fail('forbidden', format('No tenés permiso para esta acción (%s).', p_permission));
  end if;
end;
$$;

create or replace function private.require_warehouse(p_warehouse uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_access_warehouse(p_warehouse) then
    perform private.fail('warehouse_forbidden', 'No tenés acceso a ese depósito.');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Generador de políticas estándar por tabla multiempresa.
-- p_read / p_write: clave de permiso, o '*' para "cualquier miembro activo".
-- -----------------------------------------------------------------------------
create or replace function private.create_tenant_policies(
  p_table text,
  p_read text,
  p_write text,
  p_allow_delete boolean default false
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_read text := case when p_read = '*'
    then 'organization_id in (select private.member_orgs())'
    else format('organization_id in (select private.orgs_with_permission(%L))', p_read) end;
  v_write text := case when p_write = '*'
    then 'organization_id in (select private.member_orgs())'
    else format('organization_id in (select private.orgs_with_permission(%L))', p_write) end;
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (%s)',
    p_table || '_select', p_table, v_read);
  if p_write is not null then
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)',
      p_table || '_insert', p_table, v_write);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
      p_table || '_update', p_table, v_write, v_write);
    if p_allow_delete then
      execute format('create policy %I on public.%I for delete to authenticated using (%s)',
        p_table || '_delete', p_table, v_write);
    end if;
  end if;
end;
$$;

-- La baja lógica (deleted_at) exige un permiso específico, distinto de editar.
create or replace function private.guard_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is distinct from old.deleted_at
     and (select auth.uid()) is not null
     and not private.has_permission(new.organization_id, tg_argv[0]) then
    perform private.fail('forbidden', format('No tenés permiso para dar de baja (%s).', tg_argv[0]));
  end if;
  return new;
end;
$$;

-- Impide mover un registro a otra organización.
create or replace function private.guard_org_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    perform private.fail('org_immutable', 'No se puede cambiar la organización de un registro.');
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS de las tablas de esta migración
-- -----------------------------------------------------------------------------
alter table public.organizations enable row level security;
create policy organizations_select on public.organizations for select to authenticated
  using (id in (select private.member_orgs()) or (select private.is_platform_admin()));
create policy organizations_update on public.organizations for update to authenticated
  using (id in (select private.orgs_with_permission('settings.manage')))
  with check (id in (select private.orgs_with_permission('settings.manage')));

alter table public.organization_settings enable row level security;
create policy organization_settings_select on public.organization_settings for select to authenticated
  using (organization_id in (select private.member_orgs()));
create policy organization_settings_update on public.organization_settings for update to authenticated
  using (organization_id in (select private.orgs_with_permission('settings.manage')))
  with check (organization_id in (select private.orgs_with_permission('settings.manage')));

-- Usuarios que comparten al menos una organización activa con el usuario actual.
create or replace function private.colleague_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct m.user_id
  from public.organization_members m
  where m.organization_id in (select private.member_orgs());
$$;

alter table public.user_profiles enable row level security;
-- Un usuario ve su perfil y el de quienes comparten organización con él.
-- El email y el teléfono NO se exponen por columna (ver grants en 1200):
-- solo se leen con get_organization_members(), que exige users.read.
create policy user_profiles_select on public.user_profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select private.colleague_user_ids()));
create policy user_profiles_update on public.user_profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter table public.platform_admins enable row level security;
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.permissions enable row level security;
create policy permissions_select on public.permissions for select to authenticated using (true);

alter table public.roles enable row level security;
create policy roles_select on public.roles for select to authenticated
  using (organization_id in (select private.member_orgs()));
create policy roles_insert on public.roles for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('users.manage')) and not is_system);
create policy roles_update on public.roles for update to authenticated
  using (organization_id in (select private.orgs_with_permission('users.manage')))
  with check (organization_id in (select private.orgs_with_permission('users.manage')));
create policy roles_delete on public.roles for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('users.manage')) and not is_system);

alter table public.role_permissions enable row level security;
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (organization_id in (select private.member_orgs()));
create policy role_permissions_insert on public.role_permissions for insert to authenticated
  with check (organization_id in (select private.orgs_with_permission('users.manage')));
create policy role_permissions_delete on public.role_permissions for delete to authenticated
  using (organization_id in (select private.orgs_with_permission('users.manage')));

-- El rol de administrador del sistema no puede perder permisos (evita
-- que una organización quede sin nadie que la administre).
create or replace function private.guard_admin_role_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.roles r where r.id = old.role_id and r.key = 'admin' and r.is_system)
     and current_setting('app.purge_org', true) is distinct from 'on' then
    perform private.fail('admin_role_locked', 'El rol Administrador conserva todos los permisos.');
  end if;
  return old;
end;
$$;
create trigger role_permissions_admin_guard before delete on public.role_permissions
  for each row execute function private.guard_admin_role_permissions();

create or replace function private.guard_system_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_system and (new.key is distinct from old.key or new.is_system is distinct from old.is_system) then
    perform private.fail('system_role_locked', 'No se puede cambiar la clave de un rol del sistema.');
  end if;
  return new;
end;
$$;
create trigger roles_system_guard before update on public.roles
  for each row execute function private.guard_system_role();

alter table public.organization_members enable row level security;
create policy organization_members_select on public.organization_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or organization_id in (select private.orgs_with_permission('users.read'))
  );
-- Altas, bajas y cambios de rol solo por RPC (ver migración 0900).

alter table public.member_branches enable row level security;
create policy member_branches_select on public.member_branches for select to authenticated
  using (
    organization_id in (select private.orgs_with_permission('users.read'))
    or member_id in (select id from public.organization_members where user_id = (select auth.uid()))
  );

alter table public.invitations enable row level security;
create policy invitations_select on public.invitations for select to authenticated
  using (organization_id in (select private.orgs_with_permission('users.manage')));

select private.create_tenant_policies('branches', '*', 'warehouses.manage');
select private.create_tenant_policies('warehouses', '*', 'warehouses.manage');
select private.create_tenant_policies('warehouse_locations', '*', 'warehouses.manage');

create trigger branches_org_guard before update on public.branches
  for each row execute function private.guard_org_immutable();
create trigger warehouses_org_guard before update on public.warehouses
  for each row execute function private.guard_org_immutable();
create trigger warehouse_locations_org_guard before update on public.warehouse_locations
  for each row execute function private.guard_org_immutable();
