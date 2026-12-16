-- Imposter Game Room, Part 1: rooms, players, chat and live signals.
-- Run once on a fresh Supabase project.

begin;

create extension if not exists pgcrypto with schema extensions;

-- =========================================================
-- TABLES
-- =========================================================

create table public.rooms (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  invite_token   text not null unique,
  password_hash  text,
  is_permanent   boolean not null default false,
  phase          text not null default 'lobby'
                 check (phase in ('lobby','answering','reveal','voting','vote_done','results')),
  host_plays     boolean not null default true,
  created_at     timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  closed_at      timestamptz
);

-- Players who leave or are kicked keep their row (left_at / kicked).
create table public.players (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms(id) on delete cascade,
  user_id    uuid not null,
  nickname   text not null,
  is_host    boolean not null default false,
  status     text not null default 'active' check (status in ('active','waiting')),
  score      integer not null default 0,
  kicked     boolean not null default false,
  left_at    timestamptz,
  is_online  boolean not null default true,
  last_seen  timestamptz not null default now(),
  joined_at  timestamptz not null default now(),
  unique (room_id, user_id)
);

create unique index players_one_host on public.players (room_id) where is_host;

create table public.messages (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.rooms(id) on delete cascade,
  player_id  uuid not null references public.players(id) on delete cascade,
  nickname   text not null,
  text       text not null,
  created_at timestamptz not null default now()
);

create index messages_room_idx on public.messages (room_id, id);

create table public.room_signals (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  version bigint not null default 1
);

-- =========================================================
-- INTERNAL HELPERS (the browser cannot call these,
-- except is_room_member, which the security rule needs)
-- =========================================================

-- Kicked and departed players still count here, so their screen
-- receives the signal telling it to refresh. They only see a number.
create function public.is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.players p
    where p.room_id = p_room_id and p.user_id = auth.uid()
  );
$$;

create function public.bump_room(p_room_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.room_signals set version = version + 1 where room_id = p_room_id;
$$;

create function public.cleanup_rooms()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.rooms
  where (not is_permanent and last_active_at < now() - interval '6 hours')
     or (closed_at < now() - interval '10 minutes');
$$;

-- Returns the caller's player row, or raises an error.
create function public.require_player(p_room_id uuid, p_lock boolean)
returns public.players
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_closed timestamptz;
  v_player public.players;
begin
  if auth.uid() is null then
    raise exception 'You are not signed in';
  end if;

  if p_lock then
    select r.closed_at into v_closed from public.rooms r where r.id = p_room_id for update;
  else
    select r.closed_at into v_closed from public.rooms r where r.id = p_room_id;
  end if;
  if not found then
    raise exception 'Room not found';
  end if;
  if v_closed is not null then
    raise exception 'This room has been closed';
  end if;

  select * into v_player from public.players p
  where p.room_id = p_room_id and p.user_id = auth.uid();
  if not found then
    raise exception 'You are not in this room';
  end if;
  if v_player.kicked then
    raise exception 'You were removed from this room';
  end if;
  if v_player.left_at is not null then
    raise exception 'You are not in this room';
  end if;

  return v_player;
end;
$$;

-- Gives the room a new host if there is none, or the host has been
-- offline for 60 seconds. Returns true if the host changed.
create function public.ensure_host(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_host public.players;
  v_next public.players;
begin
  select * into v_host from public.players p
  where p.room_id = p_room_id and p.is_host;

  if v_host.id is not null and v_host.last_seen > now() - interval '60 seconds' then
    return false;
  end if;

  select * into v_next from public.players p
  where p.room_id = p_room_id
    and not p.is_host
    and not p.kicked
    and p.left_at is null
  order by (p.last_seen > now() - interval '40 seconds') desc, p.joined_at
  limit 1;

  if v_next.id is null then
    return false;
  end if;

  -- Never hand over from an offline host to another offline player
  if v_host.id is not null and v_next.last_seen <= now() - interval '40 seconds' then
    return false;
  end if;

  update public.players set is_host = false where room_id = p_room_id and is_host;
  update public.players set is_host = true where id = v_next.id;
  return true;
end;
$$;

-- Shared by both join functions. The room row must already be locked.
create function public.add_player(p_room_id uuid, p_nickname text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nick   text := btrim(coalesce(p_nickname, ''));
  v_player public.players;
  v_status text;
begin
  select * into v_player from public.players p
  where p.room_id = p_room_id and p.user_id = auth.uid();

  if v_player.kicked then
    raise exception 'You were removed from this room';
  end if;

  if v_player.id is not null and v_player.left_at is null then
    -- Rejoin: keep the same player
    update public.players set last_seen = now(), is_online = true where id = v_player.id;
  else
    if char_length(v_nick) < 1 or char_length(v_nick) > 20 then
      raise exception 'Nickname must be 1 to 20 characters';
    end if;
    if (select count(*) from public.players p
        where p.room_id = p_room_id and not p.kicked and p.left_at is null) >= 20 then
      raise exception 'This room is full (20 players)';
    end if;
    if exists (select 1 from public.players p
               where p.room_id = p_room_id and not p.kicked and p.left_at is null
                 and lower(p.nickname) = lower(v_nick)) then
      raise exception 'That nickname is already taken';
    end if;

    select case when r.phase = 'lobby' then 'active' else 'waiting' end
      into v_status from public.rooms r where r.id = p_room_id;

    if v_player.id is null then
      insert into public.players (room_id, user_id, nickname, status)
      values (p_room_id, auth.uid(), v_nick, v_status);
    else
      update public.players
      set nickname = v_nick, status = v_status, left_at = null,
          is_online = true, last_seen = now()
      where id = v_player.id;
    end if;
  end if;

  update public.rooms set last_active_at = now() where id = p_room_id;
  perform public.ensure_host(p_room_id);
  perform public.bump_room(p_room_id);
  return p_room_id;
end;
$$;

-- =========================================================
-- PART 1 FUNCTIONS
-- =========================================================

create function public.create_room(p_nickname text, p_password text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_nick  text := btrim(coalesce(p_nickname, ''));
  v_bytes bytea;
  v_code  text;
  v_token text;
  v_room  uuid;
begin
  if auth.uid() is null then
    raise exception 'You are not signed in';
  end if;
  if char_length(v_nick) < 1 or char_length(v_nick) > 20 then
    raise exception 'Nickname must be 1 to 20 characters';
  end if;
  if char_length(coalesce(p_password, '')) < 1 or char_length(p_password) > 50 then
    raise exception 'Password must be 1 to 50 characters';
  end if;

  perform public.cleanup_rooms();

  loop
    v_bytes := extensions.gen_random_bytes(5);
    v_code := '';
    for i in 0..4 loop
      v_code := v_code || substr(v_alphabet, 1 + get_byte(v_bytes, i) % char_length(v_alphabet), 1);
    end loop;
    v_token := encode(extensions.gen_random_bytes(24), 'hex');

    begin
      insert into public.rooms (code, invite_token, password_hash)
      values (v_code, v_token, extensions.crypt(p_password, extensions.gen_salt('bf')))
      returning id into v_room;
      exit;
    exception when unique_violation then
      -- code already used, try another
    end;
  end loop;

  insert into public.players (room_id, user_id, nickname, is_host)
  values (v_room, auth.uid(), v_nick, true);

  insert into public.room_signals (room_id) values (v_room);

  return json_build_object('room_id', v_room, 'code', v_code, 'invite_token', v_token);
end;
$$;

create function public.join_room_with_password(p_code text, p_password text, p_nickname text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid;
  v_hash text;
begin
  if auth.uid() is null then
    raise exception 'You are not signed in';
  end if;
  perform public.cleanup_rooms();

  select r.id, r.password_hash into v_room, v_hash
  from public.rooms r
  where r.code = upper(btrim(p_code)) and r.closed_at is null
  for update;

  if v_room is null or v_hash is null
     or extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    raise exception 'Wrong room code or password';
  end if;

  return public.add_player(v_room, p_nickname);
end;
$$;

create function public.join_room_with_token(p_token text, p_nickname text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid;
begin
  if auth.uid() is null then
    raise exception 'You are not signed in';
  end if;
  perform public.cleanup_rooms();

  select r.id into v_room
  from public.rooms r
  where r.invite_token = p_token and r.closed_at is null
  for update;

  if v_room is null then
    raise exception 'This invite link is no longer valid';
  end if;

  return public.add_player(v_room, p_nickname);
end;
$$;

create function public.get_state(p_room_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.players := public.require_player(p_room_id, false);
begin
  return json_build_object(
    'room', (
      select json_build_object(
        'id', r.id, 'code', r.code, 'invite_token', r.invite_token,
        'is_permanent', r.is_permanent, 'phase', r.phase, 'host_plays', r.host_plays)
      from public.rooms r where r.id = p_room_id
    ),
    'me', json_build_object(
      'id', v_me.id, 'nickname', v_me.nickname,
      'is_host', v_me.is_host, 'status', v_me.status
    ),
    'players', (
      select coalesce(json_agg(json_build_object(
        'id', p.id, 'nickname', p.nickname, 'is_host', p.is_host,
        'status', p.status, 'online', p.is_online, 'score', p.score,
        'has_answered', false, 'has_voted', false
      ) order by p.joined_at), '[]'::json)
      from public.players p
      where p.room_id = p_room_id and not p.kicked and p.left_at is null
    ),
    'round', null,
    'messages', (
      select coalesce(json_agg(json_build_object(
        'id', m.id, 'nickname', m.nickname, 'text', m.text, 'created_at', m.created_at
      ) order by m.id), '[]'::json)
      from (
        select * from public.messages
        where room_id = p_room_id
        order by id desc
        limit 100
      ) m
    )
  );
end;
$$;

create function public.heartbeat(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me      public.players := public.require_player(p_room_id, true);
  v_changed boolean := not v_me.is_online;
  v_count   integer;
begin
  update public.players set last_seen = now(), is_online = true where id = v_me.id;
  update public.rooms set last_active_at = now() where id = p_room_id;

  update public.players set is_online = false
  where room_id = p_room_id and is_online
    and last_seen < now() - interval '40 seconds';
  get diagnostics v_count = row_count;

  if public.ensure_host(p_room_id) or v_count > 0 or v_changed then
    perform public.bump_room(p_room_id);
  end if;
end;
$$;

create function public.kick_player(p_room_id uuid, p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.players := public.require_player(p_room_id, true);
begin
  if not v_me.is_host then
    raise exception 'Only the host can remove players';
  end if;
  if p_player_id = v_me.id then
    raise exception 'You cannot remove yourself';
  end if;

  update public.players set kicked = true, is_online = false
  where id = p_player_id and room_id = p_room_id and not kicked;
  if not found then
    raise exception 'Player not found';
  end if;

  perform public.bump_room(p_room_id);
end;
$$;

create function public.leave_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.players := public.require_player(p_room_id, true);
begin
  update public.players
  set left_at = now(), is_online = false, is_host = false
  where id = v_me.id;

  perform public.ensure_host(p_room_id);
  perform public.bump_room(p_room_id);
end;
$$;

-- The room is marked closed first, so everyone gets the signal.
-- It is deleted by the cleanup at least 10 minutes later.
create function public.close_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.players := public.require_player(p_room_id, true);
begin
  if not v_me.is_host then
    raise exception 'Only the host can close the room';
  end if;
  if (select r.is_permanent from public.rooms r where r.id = p_room_id) then
    raise exception 'A permanent room cannot be closed here';
  end if;

  update public.rooms set closed_at = now() where id = p_room_id;
  perform public.bump_room(p_room_id);
end;
$$;

create function public.send_message(p_room_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   public.players := public.require_player(p_room_id, true);
  v_text text := btrim(coalesce(p_text, ''));
begin
  if char_length(v_text) < 1 or char_length(v_text) > 500 then
    raise exception 'Message must be 1 to 500 characters';
  end if;

  insert into public.messages (room_id, player_id, nickname, text)
  values (p_room_id, v_me.id, v_me.nickname, v_text);

  perform public.bump_room(p_room_id);
end;
$$;

-- =========================================================
-- SECURITY
-- =========================================================

alter table public.rooms        enable row level security;
alter table public.players      enable row level security;
alter table public.messages     enable row level security;
alter table public.room_signals enable row level security;

revoke all on public.rooms, public.players, public.messages, public.room_signals
  from anon, authenticated;
grant select on public.room_signals to authenticated;

create policy "members read their room signal"
  on public.room_signals
  for select
  to authenticated
  using (public.is_room_member(room_id));

revoke all on function
  public.is_room_member(uuid),
  public.bump_room(uuid),
  public.cleanup_rooms(),
  public.require_player(uuid, boolean),
  public.ensure_host(uuid),
  public.add_player(uuid, text),
  public.create_room(text, text),
  public.join_room_with_password(text, text, text),
  public.join_room_with_token(text, text),
  public.get_state(uuid),
  public.heartbeat(uuid),
  public.kick_player(uuid, uuid),
  public.leave_room(uuid),
  public.close_room(uuid),
  public.send_message(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.is_room_member(uuid),
  public.create_room(text, text),
  public.join_room_with_password(text, text, text),
  public.join_room_with_token(text, text),
  public.get_state(uuid),
  public.heartbeat(uuid),
  public.kick_player(uuid, uuid),
  public.leave_room(uuid),
  public.close_room(uuid),
  public.send_message(uuid, text)
to authenticated;

-- =========================================================
-- LIVE UPDATES
-- =========================================================

alter publication supabase_realtime add table public.room_signals;

commit;