-- Shared Lists: push notifications when someone adds, checks or unchecks an item.
-- Run once in Supabase → SQL Editor, after 0001_init.sql.
--
-- Flow: a trigger on items writes a row to private.push_outbox and asks pg_net
-- to POST its id to the "notify" Edge Function. The function calls
-- claim_push(id) (service role only), which deletes the row and returns the
-- text plus the recipients' push subscriptions, then sends the Web Pushes.
-- Nothing is sent until private.config.notify_url is set (see README).
--
-- Notifications are off by default: a person gets them only on devices where
-- they turned them on (a row in push_subscriptions).

create extension if not exists pg_net;

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------

-- One row per device that turned notifications on.
create table public.push_subscriptions (
  endpoint   text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 2000),
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- Which events a person wants to hear about (no row = all on).
create table public.notification_prefs (
  user_id      uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  on_added     boolean not null default true,
  on_checked   boolean not null default true,
  on_unchecked boolean not null default true
);

-- Per-list mute.
alter table public.list_members add column notify boolean not null default true;

-- Internal tables, not exposed through the API.
create schema if not exists private;
revoke all on schema private from public;

create table private.config (
  key   text primary key,
  value text
);
insert into private.config (key, value) values ('notify_url', null) on conflict (key) do nothing;

create table private.push_outbox (
  id         uuid primary key default gen_random_uuid(),
  list_id    uuid not null references public.lists (id) on delete cascade,
  item_id    uuid not null,
  event      text not null check (event in ('added', 'checked', 'unchecked')),
  actor_id   uuid,
  title      text not null,
  created_at timestamptz not null default now()
);

------------------------------------------------------------------------------
-- Row-Level Security and privileges
------------------------------------------------------------------------------

alter table public.push_subscriptions enable row level security;
alter table public.notification_prefs enable row level security;

-- The private tables aren't reachable through the API at all (schema not
-- exposed, no grants). RLS with no policies is a second lock: only the
-- security-definer functions below, which run as the table owner, touch them.
alter table private.config      enable row level security;
alter table private.push_outbox enable row level security;
revoke all on private.config, private.push_outbox from public, anon, authenticated;

create policy "push_subscriptions: read own" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy "push_subscriptions: delete own" on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "notification_prefs: read own" on public.notification_prefs
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notification_prefs: insert own" on public.notification_prefs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "notification_prefs: update own" on public.notification_prefs
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "list_members: update own notify" on public.list_members
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.push_subscriptions, public.notification_prefs from anon, authenticated;

-- Subscriptions are added through save_push_subscription().
grant select, delete on public.push_subscriptions to authenticated;

grant select on public.notification_prefs to authenticated;
grant insert (user_id, on_added, on_checked, on_unchecked) on public.notification_prefs to authenticated;
grant update (user_id, on_added, on_checked, on_unchecked) on public.notification_prefs to authenticated;

grant update (notify) on public.list_members to authenticated;

------------------------------------------------------------------------------
-- Functions
------------------------------------------------------------------------------

-- Devices that should hear about `p_event` on a list: other members who haven't
-- muted the list or that kind of event.
create function private.push_recipients(p_list_id uuid, p_actor_id uuid, p_event text)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = ''
as $$
  select s.user_id, s.endpoint, s.p256dh, s.auth
  from public.list_members m
  join public.push_subscriptions s on s.user_id = m.user_id
  left join public.notification_prefs p on p.user_id = m.user_id
  where m.list_id = p_list_id
    and m.notify
    and m.user_id is distinct from p_actor_id
    and case p_event
          when 'added' then coalesce(p.on_added, true)
          when 'checked' then coalesce(p.on_checked, true)
          when 'unchecked' then coalesce(p.on_unchecked, true)
          else false
        end;
$$;

-- Save this device's push subscription for the signed-in user. If the device
-- was registered to another account before, it moves to this one.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth)
  values (p_endpoint, (select auth.uid()), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

-- Trigger: queue a notification when an item is added, checked or unchecked.
create function public.notify_item_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_event text;
  v_actor uuid := (select auth.uid());
  v_url   text;
  v_id    uuid;
begin
  if tg_op = 'INSERT' then
    v_event := 'added';
  elsif new.checked is distinct from old.checked then
    v_event := case when new.checked then 'checked' else 'unchecked' end;
  else
    return null;
  end if;

  select value into v_url from private.config where key = 'notify_url';
  if coalesce(v_url, '') = '' then
    return null;
  end if;

  if not exists (select 1 from private.push_recipients(new.list_id, v_actor, v_event)) then
    return null;
  end if;

  insert into private.push_outbox (list_id, item_id, event, actor_id, title)
  values (new.list_id, new.id, v_event, v_actor, new.title)
  returning id into v_id;

  -- Asynchronous: pg_net sends it after the transaction commits.
  perform net.http_post(url := v_url, body := jsonb_build_object('id', v_id));
  return null;
end;
$$;

create trigger items_notify after insert or update of checked on public.items
  for each row execute function public.notify_item_change();

-- Called by the Edge Function: take one queued notification (deleting it, so
-- each is sent at most once) and return what to send and to whom.
create function public.claim_push(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row   private.push_outbox;
  v_actor text;
  v_list  text;
  v_subs  jsonb;
begin
  delete from private.push_outbox where created_at < now() - interval '1 day';

  delete from private.push_outbox where id = p_id returning * into v_row;
  if v_row.id is null then
    return null;
  end if;

  select name into v_list from public.lists where id = v_row.list_id;
  if v_list is null then
    return null;
  end if;
  select display_name into v_actor from public.profiles where id = v_row.actor_id;

  select coalesce(jsonb_agg(jsonb_build_object('endpoint', r.endpoint, 'p256dh', r.p256dh, 'auth', r.auth)), '[]'::jsonb)
    into v_subs
    from private.push_recipients(v_row.list_id, v_row.actor_id, v_row.event) r;

  return jsonb_build_object(
    'list_id', v_row.list_id,
    'list_name', v_list,
    'item_id', v_row.item_id,
    'item_title', v_row.title,
    'event', v_row.event,
    'actor_name', coalesce(nullif(v_actor, ''), 'Someone'),
    'subscriptions', v_subs
  );
end;
$$;

-- Called by the Edge Function for subscriptions the push service says are gone.
create function public.drop_push_subscriptions(p_endpoints text[])
returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = any (p_endpoints);
$$;

revoke execute on function
  private.push_recipients(uuid, uuid, text), public.save_push_subscription(text, text, text),
  public.notify_item_change(), public.claim_push(uuid), public.drop_push_subscriptions(text[])
  from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.claim_push(uuid), public.drop_push_subscriptions(text[]) to service_role;
