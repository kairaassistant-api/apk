-- Kaira setup: tables + RLS + private storage bucket

create table if not exists public.kaira_state (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  mime text,
  size bigint,
  path text not null,
  summary text default '',
  content text default '',
  created_at timestamptz not null default now()
);
create index if not exists docs_user_idx on public.docs(user_id, created_at desc);

alter table public.kaira_state enable row level security;
alter table public.docs enable row level security;

drop policy if exists "own state" on public.kaira_state;
create policy "own state" on public.kaira_state
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own docs" on public.docs;
create policy "own docs" on public.docs
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- private storage bucket, each user only sees folder <their uid>/
insert into storage.buckets (id, name, public)
values ('docs', 'docs', false)
on conflict (id) do nothing;

drop policy if exists "own files" on storage.objects;
create policy "own files" on storage.objects
  for all to authenticated
  using (bucket_id = 'docs' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'docs' and (storage.foldername(name))[1] = auth.uid()::text);
