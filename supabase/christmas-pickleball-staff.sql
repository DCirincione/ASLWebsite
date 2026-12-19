begin;

create table if not exists public.xmas_pb_staff_access (
  id boolean primary key default true check (id),
  pin_hash text not null,
  failures integer not null default 0,
  locked_until timestamptz
);

create table if not exists public.xmas_pb_staff_sessions (
  token_hash bytea primary key,
  expires_at timestamptz not null
);

alter table public.xmas_pb_staff_access enable row level security;
alter table public.xmas_pb_staff_sessions enable row level security;
revoke all on public.xmas_pb_staff_access, public.xmas_pb_staff_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.xmas_pb_staff_access, public.xmas_pb_staff_sessions to service_role;

create or replace function public.xmas_pb_staff_set_pin(p_pin text)
returns void language plpgsql
set search_path = pg_catalog, extensions
as $$
begin
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    raise exception 'Enter a four-digit PIN.';
  end if;
  perform 1 from public.xmas_pb_event where id = 'XMAS-PB-2026' for update;
  insert into public.xmas_pb_staff_access (pin_hash) values (crypt(p_pin, gen_salt('bf')))
    on conflict (id) do update set pin_hash = excluded.pin_hash, failures = 0, locked_until = null;
  delete from public.xmas_pb_staff_sessions where expires_at is not null;
end;
$$;

create or replace function public.xmas_pb_staff_login(p_pin text)
returns jsonb language plpgsql
set search_path = pg_catalog, extensions
as $$
declare
  access_row public.xmas_pb_staff_access%rowtype;
  session_token text;
  next_failures integer;
  next_lock timestamptz;
begin
  select * into access_row from public.xmas_pb_staff_access where id for update;
  if not found then return jsonb_build_object('ok', false, 'configured', false); end if;
  if access_row.locked_until > now() then
    return jsonb_build_object('ok', false, 'locked', true, 'until', access_row.locked_until);
  end if;
  if p_pin ~ '^[0-9]{4}$' and access_row.pin_hash = crypt(p_pin, access_row.pin_hash) then
    update public.xmas_pb_staff_access set failures = 0, locked_until = null where id;
    delete from public.xmas_pb_staff_sessions where expires_at <= now();
    session_token := encode(gen_random_bytes(32), 'hex');
    insert into public.xmas_pb_staff_sessions (token_hash, expires_at)
      values (digest(session_token, 'sha256'), now() + interval '12 hours');
    return jsonb_build_object('ok', true, 'role', 'staff', 'token', session_token);
  end if;
  next_failures := case when access_row.locked_until is not null then 1 else access_row.failures + 1 end;
  next_lock := case when next_failures >= 6 then now() + interval '5 minutes' else null end;
  update public.xmas_pb_staff_access a set failures = next_failures,
    locked_until = next_lock where a.id;
  return jsonb_build_object('ok', false, 'left', greatest(0, 6 - next_failures),
    'locked', next_lock is not null, 'until', next_lock);
end;
$$;

create or replace function public.xmas_pb_staff_session(p_token text)
returns boolean language sql stable
set search_path = pg_catalog, extensions
as $$
  select exists (select 1 from public.xmas_pb_staff_sessions
    where token_hash = digest(p_token, 'sha256') and expires_at > now());
$$;

create or replace function public.xmas_pb_staff_logout(p_token text)
returns void language sql
set search_path = pg_catalog, extensions
as $$
  delete from public.xmas_pb_staff_sessions where token_hash = digest(p_token, 'sha256');
$$;

create or replace function public.xmas_pb_staff_save(p_base integer, p_doc jsonb, p_token text, p_log jsonb)
returns integer language plpgsql
set search_path = pg_catalog, extensions
as $$
begin
  perform 1 from public.xmas_pb_event where id = 'XMAS-PB-2026' for update;
  perform 1 from public.xmas_pb_staff_sessions
    where token_hash = digest(p_token, 'sha256') and expires_at > now() for key share;
  if not found then raise exception 'Staff session expired. Sign in again.'; end if;
  return public.xmas_pb_save(p_base, p_doc, null, null, null, p_log);
end;
$$;

revoke all on function public.xmas_pb_staff_set_pin(text), public.xmas_pb_staff_login(text),
  public.xmas_pb_staff_session(text), public.xmas_pb_staff_logout(text),
  public.xmas_pb_staff_save(integer, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.xmas_pb_staff_set_pin(text), public.xmas_pb_staff_login(text),
  public.xmas_pb_staff_session(text), public.xmas_pb_staff_logout(text),
  public.xmas_pb_staff_save(integer, jsonb, text, jsonb) to service_role;

commit;
