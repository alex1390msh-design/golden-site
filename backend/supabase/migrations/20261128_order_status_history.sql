-- MATINEX order status history
create table if not exists public.order_status_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  old_status text,
  new_status text not null check (new_status in ('pending','paid','cancelled','fulfilled','refunded')),
  note text not null check (char_length(note) between 2 and 500),
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists order_status_events_order_created_idx
  on public.order_status_events(order_id, created_at desc);
alter table public.order_status_events enable row level security;
-- No client policies. Trusted server functions only.

drop policy if exists "Customers can read their own order status history" on public.order_status_events;
create policy "Customers can read their own order status history"
  on public.order_status_events for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_status_events.order_id and o.user_id = auth.uid()
    )
  );
