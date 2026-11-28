-- MATINEX inventory migration
-- Run once in the Supabase SQL Editor after reviewing the existing products table.
alter table public.products
  add column if not exists stock_quantity integer not null default 0;

alter table public.products
  drop constraint if exists products_stock_quantity_check;
alter table public.products
  add constraint products_stock_quantity_check check (stock_quantity >= 0);
