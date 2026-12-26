-- Supabase pauses free projects without "sufficient user database activity"
-- over a week. A bare `select 1` every few days wasn't enough, so ping() now
-- writes a real row (one-row table, overwritten each time) and the workflow
-- calls it several times a day. Still reveals nothing to the caller.

create schema if not exists private;
revoke all on schema private from public;

create table if not exists private.keepalive (
  id boolean primary key default true check (id),
  pinged_at timestamptz not null default now(),
  ping_count bigint not null default 0
);

create or replace function public.ping()
returns integer
language sql volatile security definer set search_path = ''
as $$
  insert into private.keepalive (id, pinged_at, ping_count) values (true, now(), 1)
  on conflict (id) do update set pinged_at = now(), ping_count = private.keepalive.ping_count + 1;
  select 1;
$$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
