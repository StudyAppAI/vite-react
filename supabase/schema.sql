-- Study App: run this once in Supabase → SQL Editor → New query → Run.
-- Safe to run again: it only creates what is missing.

-- One row per account. Credits: 1 credit = $0.01 of Claude usage.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text not null,
  access_code text not null,
  credits numeric(12, 4) not null default 500,
  created_at timestamptz not null default now()
);

-- One row per Claude request: what it was, its tokens, and what it cost.
create table if not exists public.usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  input_tokens integer not null,
  output_tokens integer not null,
  credits numeric(12, 4) not null,
  created_at timestamptz not null default now()
);
create index if not exists usage_user_id_idx on public.usage (user_id, created_at desc);

-- Users can read only their own rows, and can't change them at all.
-- Only the app's server (which uses the secret key) creates profiles and
-- changes credits.
alter table public.profiles enable row level security;
alter table public.usage enable row level security;

drop policy if exists "Users read their own profile" on public.profiles;
create policy "Users read their own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Users read their own usage" on public.usage;
create policy "Users read their own usage" on public.usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- Takes credits off in one step and returns the new balance.
create or replace function public.spend_credits (p_user uuid, p_amount numeric)
returns numeric
language sql
security definer
set search_path = ''
as $$
  update public.profiles set credits = credits - p_amount where id = p_user returning credits;
$$;

-- Adds credits in one step and returns the new balance.
create or replace function public.add_credits (p_user uuid, p_amount numeric)
returns numeric
language sql
security definer
set search_path = ''
as $$
  update public.profiles set credits = credits + p_amount where id = p_user returning credits;
$$;

-- Only the server may call these two.
revoke all on function public.spend_credits (uuid, numeric) from public, anon, authenticated;
revoke all on function public.add_credits (uuid, numeric) from public, anon, authenticated;
grant execute on function public.spend_credits (uuid, numeric) to service_role;
grant execute on function public.add_credits (uuid, numeric) to service_role;

-- Make the new tables available to the app straight away.
notify pgrst, 'reload schema';
