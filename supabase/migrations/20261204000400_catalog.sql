-- =============================================================================
-- 0400 · Catálogo: categorías, marcas, unidades, productos y variantes
-- =============================================================================

create table public.product_categories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  parent_id        uuid,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  description      text check (char_length(description) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.product_categories (organization_id, id),
  check (parent_id is null or parent_id <> id)
);
create unique index product_categories_name_uq
  on public.product_categories (organization_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;

create table public.brands (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create unique index brands_name_uq on public.brands (organization_id, lower(name)) where deleted_at is null;

create table public.units_of_measure (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  code             text not null check (code ~ '^[A-Za-z0-9]{1,10}$'),
  name             text not null check (char_length(btrim(name)) between 1 and 40),
  allows_decimals  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create unique index units_code_uq on public.units_of_measure (organization_id, lower(code)) where deleted_at is null;

create table public.products (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  sku              text not null check (sku ~ '^[A-Za-z0-9._/-]{1,40}$'),
  barcode          text check (barcode ~ '^[A-Za-z0-9-]{4,64}$'),
  name             text not null check (char_length(btrim(name)) between 1 and 200),
  description      text check (char_length(description) <= 5000),
  category_id      uuid,
  brand_id         uuid,
  unit_id          uuid,
  cost_price       numeric(14,4) not null default 0 check (cost_price >= 0),
  sale_price       numeric(14,2) not null default 0 check (sale_price >= 0),
  tax_rate         numeric(5,2) not null default 21 check (tax_rate between 0 and 100),
  min_stock        numeric(14,3) not null default 0 check (min_stock >= 0),
  max_stock        numeric(14,3) check (max_stock is null or max_stock >= min_stock),
  reorder_qty      numeric(14,3) check (reorder_qty is null or reorder_qty > 0),
  track_expiry     boolean not null default false,
  status           public.product_status not null default 'active',
  image_path       text check (char_length(image_path) <= 300),
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.product_categories (organization_id, id),
  foreign key (organization_id, brand_id) references public.brands (organization_id, id),
  foreign key (organization_id, unit_id) references public.units_of_measure (organization_id, id)
);
create unique index products_sku_uq on public.products (organization_id, lower(sku)) where deleted_at is null;
create unique index products_barcode_uq on public.products (organization_id, barcode)
  where barcode is not null and deleted_at is null;
create index products_category_idx on public.products (category_id);
create index products_org_status_idx on public.products (organization_id, status) where deleted_at is null;
create index products_name_trgm_idx on public.products using gin (name extensions.gin_trgm_ops);

create table public.product_variants (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  product_id       uuid not null,
  sku              text not null check (sku ~ '^[A-Za-z0-9._/-]{1,40}$'),
  barcode          text check (barcode ~ '^[A-Za-z0-9-]{4,64}$'),
  name             text not null default 'Estándar' check (char_length(btrim(name)) between 1 and 120),
  attributes       jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  cost_price       numeric(14,4) check (cost_price is null or cost_price >= 0),
  sale_price       numeric(14,2) check (sale_price is null or sale_price >= 0),
  is_default       boolean not null default false,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, product_id) references public.products (organization_id, id) on delete cascade
);
create unique index product_variants_sku_uq on public.product_variants (organization_id, lower(sku)) where deleted_at is null;
create unique index product_variants_barcode_uq on public.product_variants (organization_id, barcode)
  where barcode is not null and deleted_at is null;
create unique index product_variants_default_uq on public.product_variants (product_id) where is_default;
create index product_variants_product_idx on public.product_variants (product_id);

-- Timestamps, inmutabilidad de organización y baja lógica con permiso propio
create trigger product_categories_updated_at before update on public.product_categories
  for each row execute function private.set_updated_at();
create trigger brands_updated_at before update on public.brands
  for each row execute function private.set_updated_at();
create trigger units_updated_at before update on public.units_of_measure
  for each row execute function private.set_updated_at();
create trigger products_updated_at before update on public.products
  for each row execute function private.set_updated_at();
create trigger product_variants_updated_at before update on public.product_variants
  for each row execute function private.set_updated_at();

create trigger products_org_guard before update on public.products
  for each row execute function private.guard_org_immutable();
create trigger product_variants_org_guard before update on public.product_variants
  for each row execute function private.guard_org_immutable();
create trigger products_soft_delete_guard before update on public.products
  for each row execute function private.guard_soft_delete('products.delete');
create trigger product_categories_soft_delete_guard before update on public.product_categories
  for each row execute function private.guard_soft_delete('products.delete');

-- Todo producto tiene una variante por defecto: el inventario siempre se
-- registra por variante, haya o no talles/colores.
create or replace function private.ensure_default_variant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.product_variants (organization_id, product_id, sku, barcode, name, is_default)
    values (new.organization_id, new.id, new.sku, new.barcode, 'Estándar', true);
  elsif new.sku is distinct from old.sku or new.barcode is distinct from old.barcode
        or new.deleted_at is distinct from old.deleted_at then
    update public.product_variants
       set sku = new.sku,
           barcode = new.barcode,
           deleted_at = case when new.deleted_at is not null then coalesce(deleted_at, new.deleted_at) else null end
     where product_id = new.id and is_default;
    if new.deleted_at is not null then
      update public.product_variants set deleted_at = coalesce(deleted_at, new.deleted_at)
       where product_id = new.id;
    end if;
  end if;
  return new;
end;
$$;
create trigger products_default_variant after insert or update on public.products
  for each row execute function private.ensure_default_variant();

create trigger products_audit after insert or update on public.products
  for each row execute function private.audit_row();
create trigger product_variants_audit after insert or update on public.product_variants
  for each row execute function private.audit_row();

select private.create_tenant_policies('product_categories', 'products.read', 'products.write');
select private.create_tenant_policies('brands', 'products.read', 'products.write');
select private.create_tenant_policies('units_of_measure', 'products.read', 'products.write');
select private.create_tenant_policies('products', 'products.read', 'products.write');
select private.create_tenant_policies('product_variants', 'products.read', 'products.write');
