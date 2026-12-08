-- =============================================================================
-- 0800 · Finanzas y costos (gestión administrativa interna)
-- No reemplaza un sistema contable profesional ni emite comprobantes fiscales.
-- =============================================================================

create table public.finance_categories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  kind             public.finance_kind not null,
  name             text not null check (char_length(btrim(name)) between 2 and 80),
  is_operating     boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id)
);
create unique index finance_categories_name_uq on public.finance_categories (organization_id, kind, lower(name))
  where deleted_at is null;
create trigger finance_categories_updated_at before update on public.finance_categories
  for each row execute function private.set_updated_at();

create table public.finance_transactions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete cascade,
  branch_id        uuid,
  category_id      uuid not null,
  kind             public.finance_kind not null,
  amount           numeric(14,2) not null check (amount > 0),
  currency         char(3) not null default 'ARS',
  occurred_on      date not null default current_date,
  description      text not null check (char_length(btrim(description)) between 2 and 300),
  payment_method   text check (payment_method in ('cash', 'transfer', 'card', 'check', 'other')),
  reference_type   text check (reference_type in ('sales_order', 'purchase_order')),
  reference_id     uuid,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, category_id) references public.finance_categories (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create index finance_transactions_org_date_idx on public.finance_transactions (organization_id, occurred_on desc)
  where deleted_at is null;
create index finance_transactions_reference_idx on public.finance_transactions (reference_type, reference_id);
create trigger finance_transactions_updated_at before update on public.finance_transactions
  for each row execute function private.set_updated_at();
create trigger finance_transactions_org_guard before update on public.finance_transactions
  for each row execute function private.guard_org_immutable();
create trigger finance_transactions_audit after insert or update on public.finance_transactions
  for each row execute function private.audit_row();

-- El tipo del movimiento debe coincidir con el de su categoría.
create or replace function private.finance_kind_matches()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.finance_categories c
    where c.id = new.category_id and c.kind = new.kind
  ) then
    perform private.fail('category_kind', 'La categoría no corresponde al tipo de movimiento.');
  end if;
  return new;
end;
$$;
create trigger finance_transactions_kind before insert or update on public.finance_transactions
  for each row execute function private.finance_kind_matches();

select private.create_tenant_policies('finance_categories', 'finance.read', 'finance.write');
select private.create_tenant_policies('finance_transactions', 'finance.read', 'finance.write');
create trigger finance_transactions_soft_delete_guard before update on public.finance_transactions
  for each row execute function private.guard_soft_delete('finance.write');
