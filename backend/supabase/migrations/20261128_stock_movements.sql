-- MATINEX stock movement audit log
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  quantity_before integer not null check (quantity_before >= 0),
  quantity_change integer not null check (quantity_change <> 0),
  quantity_after integer not null check (quantity_after >= 0),
  reason text not null check (char_length(reason) between 2 and 240),
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_product_created_idx
  on public.stock_movements(product_id, created_at desc);
alter table public.stock_movements enable row level security;
-- No client policies: only trusted server functions using the service role can write/read this audit log.
