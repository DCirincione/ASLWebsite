begin;

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.xmas_pb_event (
  id text primary key,
  version integer not null default 0,
  doc jsonb
);

create table if not exists public.xmas_pb_access (
  team_id text primary key,
  pin text not null unique check (pin ~ '^[0-9]{4}$'),
  pin_hash text not null,
  active boolean not null,
  failures integer not null default 0,
  locked_until timestamptz
);

create table if not exists public.xmas_pb_sessions (
  token_hash bytea primary key,
  team_id text not null references public.xmas_pb_access(team_id) on delete cascade,
  expires_at timestamptz not null
);

create index if not exists xmas_pb_sessions_team on public.xmas_pb_sessions(team_id);

create table if not exists public.xmas_pb_assets (
  team_id text primary key,
  icon text not null,
  card text
);

create table if not exists public.xmas_pb_history (
  kind text not null check (kind in ('log', 'snapshot')),
  id text not null,
  at timestamptz not null default now(),
  data jsonb not null,
  primary key (kind, id)
);

alter table public.xmas_pb_event enable row level security;
alter table public.xmas_pb_access enable row level security;
alter table public.xmas_pb_sessions enable row level security;
alter table public.xmas_pb_assets enable row level security;
alter table public.xmas_pb_history enable row level security;

revoke all on public.xmas_pb_event, public.xmas_pb_access, public.xmas_pb_sessions,
  public.xmas_pb_assets, public.xmas_pb_history from public, anon, authenticated;
grant select, insert, update, delete on public.xmas_pb_event, public.xmas_pb_access,
  public.xmas_pb_sessions, public.xmas_pb_assets, public.xmas_pb_history to service_role;

insert into public.xmas_pb_event(id) values ('XMAS-PB-2026') on conflict (id) do nothing;

create or replace function public.xmas_pb_login(p_team text, p_pin text)
returns jsonb language plpgsql
set search_path = pg_catalog, extensions
as $$
declare
  v_team public.xmas_pb_access%rowtype;
  v_token text;
  v_failed integer;
  v_until timestamptz;
begin
  select * into v_team from public.xmas_pb_access where team_id = p_team and active for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_team.locked_until > now() then
    return jsonb_build_object('ok', false, 'locked', true, 'until', v_team.locked_until);
  end if;
  if p_pin ~ '^[0-9]{4}$' and v_team.pin_hash = crypt(p_pin, v_team.pin_hash) then
    update public.xmas_pb_access set failures = 0, locked_until = null where team_id = p_team;
    delete from public.xmas_pb_sessions where team_id = p_team and expires_at <= now();
    v_token := encode(gen_random_bytes(32), 'hex');
    insert into public.xmas_pb_sessions(token_hash, team_id, expires_at)
      values (digest(v_token, 'sha256'), p_team, now() + interval '24 hours');
    return jsonb_build_object('ok', true, 'role', 'team', 'teamId', p_team, 'token', v_token);
  end if;
  v_failed := case when v_team.locked_until is not null then 1 else v_team.failures + 1 end;
  v_until := case when v_failed >= 6 then now() + interval '5 minutes' else null end;
  update public.xmas_pb_access set failures = v_failed, locked_until = v_until where team_id = p_team;
  return jsonb_build_object('ok', false, 'left', greatest(0, 6 - v_failed),
    'locked', v_until is not null, 'until', v_until);
end;
$$;

create or replace function public.xmas_pb_session_team(p_token text)
returns text language sql stable
set search_path = pg_catalog, extensions
as $$
  select s.team_id from public.xmas_pb_sessions s
  join public.xmas_pb_access a on a.team_id = s.team_id
  where s.token_hash = digest(p_token, 'sha256') and s.expires_at > now() and a.active;
$$;

create or replace function public.xmas_pb_logout(p_token text)
returns void language sql
set search_path = pg_catalog, extensions
as $$
  delete from public.xmas_pb_sessions where token_hash = digest(p_token, 'sha256');
$$;

create or replace function public.xmas_pb_new_pin()
returns text language plpgsql
set search_path = pg_catalog, extensions
as $$
declare v_pin text;
begin
  loop
    v_pin := lpad((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 10000)::text, 4, '0');
    exit when v_pin <> '1234' and v_pin !~ '^([0-9])\1{3}$'
      and not exists (select 1 from public.xmas_pb_access where pin = v_pin);
  end loop;
  return v_pin;
end;
$$;

create or replace function public.xmas_pb_save(
  p_base integer, p_doc jsonb, p_team text, p_token text, p_photo jsonb, p_log jsonb
)
returns integer language plpgsql
set search_path = pg_catalog, extensions
as $$
declare
  v_version integer;
  v_team jsonb;
  v_id text;
  v_pin text;
  v_active boolean;
begin
  select version into v_version from public.xmas_pb_event where id = 'XMAS-PB-2026' for update;
  if v_version is distinct from p_base then raise exception 'stale tournament version'; end if;
  if p_team is not null and public.xmas_pb_session_team(p_token) is distinct from p_team then
    raise exception 'Team session expired. Sign in again.';
  end if;

  if p_team is null then
    -- Keep the credentials of existing teams through schedule rebuilds and roster refreshes.
    update public.xmas_pb_access a set active = false
      where a.active and not exists (select 1 from jsonb_array_elements(p_doc->'teams') t
        where t->>'id' = a.team_id and coalesce(t->>'status', 'ok') not in ('dropped', 'waiting'));
    delete from public.xmas_pb_sessions s using public.xmas_pb_access a
      where s.team_id = a.team_id and not a.active;
    for v_team in select value from jsonb_array_elements(p_doc->'teams') loop
      v_id := v_team->>'id';
      v_active := coalesce(v_team->>'status', 'ok') not in ('dropped', 'waiting');
      if exists (select 1 from public.xmas_pb_access where team_id = v_id) then
        update public.xmas_pb_access set active = v_active where team_id = v_id and active <> v_active;
      else
        v_pin := public.xmas_pb_new_pin();
        insert into public.xmas_pb_access(team_id, pin, pin_hash, active)
          values (v_id, v_pin, crypt(v_pin, gen_salt('bf')), v_active);
      end if;
    end loop;
  end if;

  if p_photo is not null then
    if p_photo->>'icon' is null then
      delete from public.xmas_pb_assets where team_id = p_photo->>'teamId';
    else
      insert into public.xmas_pb_assets(team_id, icon, card)
        values (p_photo->>'teamId', p_photo->>'icon', p_photo->>'card')
        on conflict (team_id) do update set icon = excluded.icon, card = excluded.card;
    end if;
  end if;
  if p_log is not null then
    insert into public.xmas_pb_history(kind, id, data) values ('log', p_log->>'id', p_log);
  end if;
  update public.xmas_pb_event set version = v_version + 1, doc = p_doc where id = 'XMAS-PB-2026';
  return v_version + 1;
end;
$$;

create or replace function public.xmas_pb_change_pin(p_team text, p_pin text)
returns text language plpgsql
set search_path = pg_catalog, extensions
as $$
begin
  perform 1 from public.xmas_pb_event where id = 'XMAS-PB-2026' for update;
  if p_pin is null then p_pin := public.xmas_pb_new_pin(); end if;
  if p_pin !~ '^[0-9]{4}$' then raise exception 'Enter a four-digit PIN.'; end if;
  update public.xmas_pb_access set pin = p_pin, pin_hash = crypt(p_pin, gen_salt('bf')),
    failures = 0, locked_until = null where team_id = p_team;
  if not found then raise exception 'Team not found.'; end if;
  delete from public.xmas_pb_sessions where team_id = p_team;
  return p_pin;
end;
$$;

revoke all on function public.xmas_pb_login(text, text), public.xmas_pb_session_team(text),
  public.xmas_pb_logout(text), public.xmas_pb_new_pin(), public.xmas_pb_save(integer, jsonb, text, text, jsonb, jsonb),
  public.xmas_pb_change_pin(text, text) from public, anon, authenticated;
grant execute on function public.xmas_pb_login(text, text), public.xmas_pb_session_team(text),
  public.xmas_pb_logout(text), public.xmas_pb_new_pin(), public.xmas_pb_save(integer, jsonb, text, text, jsonb, jsonb),
  public.xmas_pb_change_pin(text, text) to service_role;

commit;
