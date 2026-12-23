-- Run this once in Supabase Dashboard -> SQL Editor -> New query
-- Creates the table used by PulseRep for exact-name profiles, password hashes, and cloud rep sync.

create table if not exists public.pulserep_members (
  name text primary key,
  pw_salt text not null default '',
  pw_hash text not null default '',
  history jsonb not null default '{}'::jsonb,
  by_exercise jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.pulserep_members enable row level security;

-- Note: This enables direct browser sync using your publishable key.
-- For stronger per-user database isolation later, switch to Supabase Auth (email/password).
drop policy if exists "Allow public read pulserep_members" on public.pulserep_members;
create policy "Allow public read pulserep_members"
  on public.pulserep_members for select
  using (true);

drop policy if exists "Allow public insert pulserep_members" on public.pulserep_members;
create policy "Allow public insert pulserep_members"
  on public.pulserep_members for insert
  with check (true);

drop policy if exists "Allow public update pulserep_members" on public.pulserep_members;
create policy "Allow public update pulserep_members"
  on public.pulserep_members for update
  using (true)
  with check (true);
