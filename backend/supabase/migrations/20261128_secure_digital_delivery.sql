-- Secure digital file delivery: private bucket, no public object access.
alter table public.products
  add column if not exists delivery_file_path text;

insert into storage.buckets (id, name, public, file_size_limit)
values ('matinex-deliveries', 'matinex-deliveries', false, 104857600)
on conflict (id) do update set public = false;

-- Do not create storage.objects policies for anon/authenticated users.
-- Only trusted Edge Functions using the service-role key can create short-lived signed URLs.
