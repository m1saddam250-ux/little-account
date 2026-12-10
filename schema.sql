-- Run this in Supabase SQL Editor. Event log enables offline-first multi-device sync.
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
  created_at timestamptz not null default now(),
  constraint sync_events_device_seq unique(user_id, device_id, seq),
  constraint sync_events_payload_check check ((operation = 'delete') or payload is not null)
);
create index if not exists sync_events_user_id_id_idx on public.sync_events(user_id, id);
alter table public.sync_events enable row level security;
drop policy if exists "read own sync events" on public.sync_events;
create policy "read own sync events" on public.sync_events for select to authenticated using (auth.uid() = user_id);
drop policy if exists "insert own sync events" on public.sync_events;
create policy "insert own sync events" on public.sync_events for insert to authenticated with check (auth.uid() = user_id);
