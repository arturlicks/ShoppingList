-- Shared Lists: initial schema.
-- Run once in Supabase → SQL Editor (or `supabase db push`).
--
-- Model: a user owns lists; list_members says who can see/edit a list;
-- items belong to a list; list_invites holds share codes.
-- Every table has Row-Level Security: you only ever see lists you are a member of.

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at   timestamptz not null default now()
);

create table public.lists (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 200),
  owner_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.list_members (
  list_id   uuid not null references public.lists (id) on delete cascade,
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      text not null default 'editor' check (role in ('owner', 'editor')),
  joined_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
create index list_members_user_id_idx on public.list_members (user_id);

create table public.items (
  id         uuid primary key default gen_random_uuid(),
  list_id    uuid not null references public.lists (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 500),
  note       text check (note is null or char_length(note) <= 5000),
  checked    boolean not null default false,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  position   double precision not null default extract(epoch from clock_timestamp()),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index items_list_id_idx on public.items (list_id);

create table public.list_invites (
  code       text primary key,
  list_id    uuid not null references public.lists (id) on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked    boolean not null default false
);
create index list_invites_list_id_idx on public.list_invites (list_id);

------------------------------------------------------------------------------
-- Helper functions (security definer: they read list_members without going
-- through RLS, so policies that call them don't recurse into themselves)
------------------------------------------------------------------------------

create function public.is_list_member(p_list_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.list_members
    where list_id = p_list_id and user_id = (select auth.uid())
  );
$$;

create function public.is_list_owner(p_list_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.lists
    where id = p_list_id and owner_id = (select auth.uid())
  );
$$;

create function public.shares_list_with(p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.list_members mine
    join public.list_members theirs on theirs.list_id = mine.list_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user_id
  );
$$;

------------------------------------------------------------------------------
-- Triggers
------------------------------------------------------------------------------

-- Create a profile row for every new auth user.
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1), '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep updated_at current.
create function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger lists_set_updated_at before update on public.lists
  for each row execute function public.set_updated_at();
create trigger items_set_updated_at before update on public.items
  for each row execute function public.set_updated_at();

-- The creator of a list becomes its owner member.
create function public.add_owner_membership()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.list_members (list_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger lists_add_owner after insert on public.lists
  for each row execute function public.add_owner_membership();

-- Record who checked an item and when (server-side, so clients can't fake it).
create function public.stamp_item_checked()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.checked and (tg_op = 'INSERT' or not old.checked) then
    new.checked_by := auth.uid();
    new.checked_at := now();
  elsif not new.checked then
    new.checked_by := null;
    new.checked_at := null;
  else
    new.checked_by := old.checked_by;
    new.checked_at := old.checked_at;
  end if;
  return new;
end;
$$;

create trigger items_stamp_checked before insert or update on public.items
  for each row execute function public.stamp_item_checked();

------------------------------------------------------------------------------
-- Row-Level Security
------------------------------------------------------------------------------

alter table public.profiles     enable row level security;
alter table public.lists        enable row level security;
alter table public.list_members enable row level security;
alter table public.items        enable row level security;
alter table public.list_invites enable row level security;

-- profiles: see yourself and people you share a list with; edit only yourself.
create policy "profiles: read self and co-members" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_list_with(id));
create policy "profiles: update self" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- lists: members read and rename; anyone signed in can create (as owner); owner deletes.
create policy "lists: members read" on public.lists
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_list_member(id));
create policy "lists: create as owner" on public.lists
  for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "lists: members rename" on public.lists
  for update to authenticated
  using (public.is_list_member(id)) with check (public.is_list_member(id));
create policy "lists: owner deletes" on public.lists
  for delete to authenticated
  using (owner_id = (select auth.uid()));

-- list_members: members see each other. Joining only happens via join_list_by_code().
-- A member can leave; the owner can remove others. The owner row can't be deleted
-- (delete the list instead).
create policy "list_members: members read" on public.list_members
  for select to authenticated
  using (public.is_list_member(list_id));
create policy "list_members: leave or owner removes" on public.list_members
  for delete to authenticated
  using (role <> 'owner' and (user_id = (select auth.uid()) or public.is_list_owner(list_id)));

-- items: full access for list members.
create policy "items: members read" on public.items
  for select to authenticated using (public.is_list_member(list_id));
create policy "items: members add" on public.items
  for insert to authenticated with check (public.is_list_member(list_id));
create policy "items: members edit" on public.items
  for update to authenticated
  using (public.is_list_member(list_id)) with check (public.is_list_member(list_id));
create policy "items: members delete" on public.items
  for delete to authenticated using (public.is_list_member(list_id));

-- list_invites: members can see codes; creation goes through create_invite();
-- the creator or the list owner can revoke.
create policy "list_invites: members read" on public.list_invites
  for select to authenticated using (public.is_list_member(list_id));
create policy "list_invites: creator or owner revokes" on public.list_invites
  for update to authenticated
  using (created_by = (select auth.uid()) or public.is_list_owner(list_id))
  with check (created_by = (select auth.uid()) or public.is_list_owner(list_id));

------------------------------------------------------------------------------
-- Table privileges (explicit, so nothing depends on project defaults).
-- anon gets nothing; column-level grants stop members changing owner/ids.
------------------------------------------------------------------------------

revoke all on public.profiles, public.lists, public.list_members, public.items, public.list_invites
  from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;

grant select, delete on public.lists to authenticated;
grant insert (id, name, owner_id) on public.lists to authenticated;
grant update (name) on public.lists to authenticated;

grant select, delete on public.list_members to authenticated;

grant select, delete on public.items to authenticated;
grant insert (id, list_id, title, note, checked, position) on public.items to authenticated;
grant update (title, note, checked, position) on public.items to authenticated;

grant select on public.list_invites to authenticated;
grant update (revoked) on public.list_invites to authenticated;

------------------------------------------------------------------------------
-- RPCs
------------------------------------------------------------------------------

-- Return an active share code for a list (reusing one if it exists).
create function public.create_invite(p_list_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I/L
begin
  if (select auth.uid()) is null or not public.is_list_member(p_list_id) then
    raise exception 'not a member of this list' using errcode = '42501';
  end if;

  select code into v_code
  from public.list_invites
  where list_id = p_list_id and not revoked and expires_at > now() + interval '1 day'
  order by created_at desc
  limit 1;

  if v_code is not null then
    return v_code;
  end if;

  loop
    select string_agg(substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1), '')
      into v_code
      from generate_series(1, 8);
    begin
      insert into public.list_invites (code, list_id, created_by)
      values (v_code, p_list_id, (select auth.uid()));
      return v_code;
    exception when unique_violation then
      -- extremely unlikely collision; try another code
    end;
  end loop;
end;
$$;

-- Look up what an invite code points to, so the join screen can show it.
create function public.get_invite_info(p_code text)
returns table (list_id uuid, list_name text, invited_by text, already_member boolean)
language sql stable security definer set search_path = ''
as $$
  select l.id, l.name, p.display_name, public.is_list_member(l.id)
  from public.list_invites i
  join public.lists l on l.id = i.list_id
  join public.profiles p on p.id = i.created_by
  where i.code = upper(trim(p_code)) and not i.revoked and i.expires_at > now()
    and (select auth.uid()) is not null;
$$;

-- Join a list using a share code. Returns the list id.
create function public.join_list_by_code(p_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_list_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;

  select list_id into v_list_id
  from public.list_invites
  where code = upper(trim(p_code)) and not revoked and expires_at > now();

  if v_list_id is null then
    raise exception 'invite code is invalid or expired' using errcode = 'P0002';
  end if;

  insert into public.list_members (list_id, user_id, role)
  values (v_list_id, (select auth.uid()), 'editor')
  on conflict (list_id, user_id) do nothing;

  return v_list_id;
end;
$$;

revoke execute on function
  public.is_list_member(uuid), public.is_list_owner(uuid), public.shares_list_with(uuid),
  public.create_invite(uuid), public.get_invite_info(text), public.join_list_by_code(text),
  public.handle_new_user(), public.add_owner_membership()
  from public, anon;
grant execute on function
  public.is_list_member(uuid), public.is_list_owner(uuid), public.shares_list_with(uuid),
  public.create_invite(uuid), public.get_invite_info(text), public.join_list_by_code(text)
  to authenticated;

-- Cheap no-op the keepalive workflow calls so the free project isn't paused
-- for inactivity. Reveals nothing.
create function public.ping()
returns integer
language sql stable set search_path = ''
as $$ select 1 $$;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

------------------------------------------------------------------------------
-- Realtime: broadcast row changes on these tables (RLS still applies, so each
-- subscriber only receives changes to lists they are a member of).
------------------------------------------------------------------------------

alter publication supabase_realtime add table public.items, public.lists, public.list_members;
