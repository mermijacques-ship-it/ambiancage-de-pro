-- Optional Supabase schema for real-time Pronos sync between Stouf and Jacques.
-- Run this once in Supabase > SQL Editor, then paste your URL & Anon Key into web/js/config.js.

create table if not exists public.pronos (
  league_code text not null,
  series text not null check (series in ('f1', 'motogp')),
  season integer not null,
  player text not null check (player in ('stouf', 'jacques')),
  round integer not null,
  pole text,
  sprint_winner text,
  p1 text,
  p2 text,
  p3 text,
  updated_at timestamptz not null default now(),
  primary key (league_code, series, season, player, round)
);

-- If the table already existed before Sprint predictions were added:
-- alter table public.pronos add column if not exists sprint_winner text;

alter table public.pronos enable row level security;
grant select, insert, update on public.pronos to anon;

-- Simple scoped policies (no login required for Stouf).
-- Keep your league_code private between Stouf and Jacques.
drop policy if exists "read_league_pronos" on public.pronos;
create policy "read_league_pronos"
  on public.pronos for select
  using (league_code = 'stouf-jacques-2027');

drop policy if exists "insert_league_pronos" on public.pronos;
create policy "insert_league_pronos"
  on public.pronos for insert
  with check (league_code = 'stouf-jacques-2027');

drop policy if exists "update_league_pronos" on public.pronos;
create policy "update_league_pronos"
  on public.pronos for update
  using (league_code = 'stouf-jacques-2027')
  with check (league_code = 'stouf-jacques-2027');
