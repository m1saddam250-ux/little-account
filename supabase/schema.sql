-- Run this script once in Supabase SQL Editor for cloud synchronization.
create table if not exists public.sync_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  seq bigint not null,
  entity_type text not null check (entity_type in ('categories','accounts','transactions')),
  entity_id text not null,
  operation text not null check (operation in ('upsert','delete')),
  payload jsonb,
  changed_at timestamptz not null,
  constraint sync_events_device_seq_unique unique (user_id, device_id, seq)
);

create index if not exists sync_events_user_id_id_idx
  on public.sync_events (user_id, id);

alter table public.sync_events enable row level security;

-- Explicit least-privilege Data API grants; anonymous users get no access.
revoke all on table public.sync_events from anon, authenticated;
grant select, insert, update on table public.sync_events to authenticated;
grant usage, select on sequence public.sync_events_id_seq to authenticated;

drop policy if exists sync_events_select_own on public.sync_events;
create policy sync_events_select_own on public.sync_events
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists sync_events_insert_own on public.sync_events;
create policy sync_events_insert_own on public.sync_events
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists sync_events_update_own on public.sync_events;
create policy sync_events_update_own on public.sync_events
  for update to authenticated using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
