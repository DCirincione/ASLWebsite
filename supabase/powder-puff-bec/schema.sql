-- =====================================================================
-- Powder Puff Flag Football + BEC Eating Contest — Supabase setup
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- BEFORE RUNNING: change REPLACE_WITH_ADMIN_PASSWORD (near the bottom).
-- Already set up before Nov 27? Just run supabase/upgrade-pins.sql instead.
--
-- Every table/function starts with pp_, so nothing collides with the
-- golf leaderboard (cup_) or the main site in the same project.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tables ----------------------------------------------------

-- Tournament + contest settings, each stored as one JSON document.
create table if not exists pp_doc (
  key        text primary key check (key in ('tourney', 'bec')),
  data       jsonb not null default '{}',
  version    int not null default 1,
  updated_at timestamptz not null default now()
);

-- Contestant photos and team logos (small compressed images; empty = cleared).
create table if not exists pp_photo (
  id         text primary key,
  data       text not null,
  updated_at timestamptz not null default now()
);

-- One row per eater. main = contest count, eatoff = tiebreak count.
create table if not exists pp_contestant (
  id         text primary key,
  name       text not null,
  judge      int check (judge between 1 and 3),
  sort       int not null default 0,
  main       numeric(4,1) not null default 0 check (main between 0 and 99),
  eatoff     numeric(4,1) not null default 0 check (eatoff between 0 and 99),
  in_eatoff  boolean not null default false,
  removed    boolean not null default false,  -- hidden, never deleted
  updated_at timestamptz not null default now()
);

-- The one shared clock every screen counts down from.
create table if not exists pp_timer (
  id         int primary key default 1 check (id = 1),
  mode       text not null default 'main' check (mode in ('main', 'eatoff')),
  eat_ms     int not null default 480000,
  chew_ms    int not null default 30000,
  started_at timestamptz,
  elapsed_ms int not null default 0,
  running    boolean not null default false,
  locked     boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Secret tables: no read policy, so the public key can't see them.
create table if not exists pp_judge (
  judge_no int primary key check (judge_no between 1 and 3),
  code     text not null unique
);
create table if not exists pp_admin (
  id            int primary key default 1 check (id = 1),
  password_hash text not null
);
create table if not exists pp_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  who          text,
  area         text,
  note         text,
  doc_key      text,
  prev         jsonb,
  prev_version int,
  undone       boolean not null default false
);

-- ---------- Row level security ---------------------------------------
alter table pp_doc        enable row level security;
alter table pp_photo      enable row level security;
alter table pp_contestant enable row level security;
alter table pp_timer      enable row level security;
alter table pp_judge      enable row level security;
alter table pp_admin      enable row level security;
alter table pp_log        enable row level security;

do $$
declare t text;
begin
  foreach t in array array['pp_doc','pp_photo','pp_contestant','pp_timer'] loop
    execute format('drop policy if exists "public read" on %I', t);
    execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- ---------- Realtime --------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['pp_doc','pp_photo','pp_contestant','pp_timer'] loop
    begin
      execute format('alter publication supabase_realtime add table %I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- ---------- Helpers ---------------------------------------------------

create or replace function pp_require_admin(p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from pp_admin where password_hash = crypt(coalesce(p_password, ''), password_hash)) then
    raise exception 'not_authorized' using errcode = '28000';
  end if;
end $$;

create or replace function pp_elapsed(t pp_timer)
returns bigint language sql volatile set search_path = public as $$
  select case when t.running and t.started_at is not null
    then greatest(0, floor(extract(epoch from (clock_timestamp() - t.started_at)) * 1000))::bigint
    else t.elapsed_ms::bigint end
$$;

-- Judges can count once the clock has started, until 2 seconds after chewing time ends.
create or replace function pp_judges_open()
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare t pp_timer; e bigint;
begin
  select * into t from pp_timer where id = 1;
  if not found or t.locked then return false; end if;
  e := pp_elapsed(t);
  if not t.running and e = 0 then return false; end if;
  return e < t.eat_ms + t.chew_ms + 2000;
end $$;

create or replace function pp_new_code()
returns text language sql volatile set search_path = public, extensions as $$
  select substr(translate(encode(gen_random_bytes(9), 'base64'), '+/=', 'xyz'), 1, 10)
$$;

-- Server clock in milliseconds (every screen syncs its countdown to this).
create or replace function pp_now()
returns bigint language sql volatile set search_path = public as $$
  select floor(extract(epoch from clock_timestamp()) * 1000)::bigint
$$;

-- ---------- Judge functions ------------------------------------------

create or replace function pp_judge_whoami(p_code text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('judge', judge_no) from pp_judge where code = p_code
$$;

-- Returns {ok, value, field} or {ok:false, error: bad_code|invalid|not_yours|locked|not_in_eatoff}
create or replace function pp_judge_bump(p_code text, p_contestant text, p_delta numeric)
returns json language plpgsql security definer set search_path = public as $$
declare v_judge int; c pp_contestant; t pp_timer; v numeric;
begin
  select judge_no into v_judge from pp_judge where code = p_code;
  if v_judge is null then return json_build_object('ok', false, 'error', 'bad_code'); end if;
  if p_delta not in (0.5, -0.5, 1, -1) then return json_build_object('ok', false, 'error', 'invalid'); end if;
  select * into c from pp_contestant where id = p_contestant and not removed for update;
  if not found then return json_build_object('ok', false, 'error', 'invalid'); end if;
  if c.judge is distinct from v_judge then return json_build_object('ok', false, 'error', 'not_yours'); end if;
  if not pp_judges_open() then return json_build_object('ok', false, 'error', 'locked'); end if;
  select * into t from pp_timer where id = 1;
  if t.mode = 'eatoff' then
    if not c.in_eatoff then return json_build_object('ok', false, 'error', 'not_in_eatoff'); end if;
    v := least(99, greatest(0, c.eatoff + p_delta));
    update pp_contestant set eatoff = v, updated_at = now() where id = c.id;
  else
    v := least(99, greatest(0, c.main + p_delta));
    update pp_contestant set main = v, updated_at = now() where id = c.id;
  end if;
  insert into pp_log (who, area, note) values ('Judge ' || v_judge, 'contest',
    c.name || ': ' || case when p_delta > 0 then '+' else '' end || p_delta || ' → ' || v || case when t.mode = 'eatoff' then ' (eat-off)' else '' end);
  return json_build_object('ok', true, 'value', v, 'field', case when t.mode = 'eatoff' then 'eatoff' else 'main' end);
end $$;

-- ---------- Admin functions (password checked on every call) --------

create or replace function pp_admin_login(p_password text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  return true;
exception when sqlstate '28000' then
  return false;
end $$;

-- Save a whole document. Fails with 'stale' if someone else saved first
-- (the app then reloads and re-applies the change automatically).
create or replace function pp_admin_save(p_password text, p_who text, p_key text, p_data jsonb, p_version int, p_note text)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare d pp_doc;
begin
  perform pp_require_admin(p_password);
  select * into d from pp_doc where key = p_key for update;
  if not found then raise exception 'Unknown document %', p_key; end if;
  if d.version <> p_version then raise exception 'stale'; end if;
  insert into pp_log (who, area, note, doc_key, prev, prev_version)
  values (p_who, case when p_key = 'tourney' then 'tournament' else 'contest' end, p_note, p_key, d.data, d.version);
  update pp_doc set data = p_data, version = d.version + 1, updated_at = now() where key = p_key;
  return d.version + 1;
end $$;

-- Undo the last saved change to a document. Returns its note, or null if nothing to undo.
create or replace function pp_admin_undo(p_password text, p_who text, p_key text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare d pp_doc; e pp_log;
begin
  perform pp_require_admin(p_password);
  select * into d from pp_doc where key = p_key for update;
  select * into e from pp_log where doc_key = p_key and prev is not null and not undone order by id desc limit 1;
  if not found or e.prev_version <> d.version - 1 then return null; end if;
  update pp_log set undone = true where id = e.id;
  update pp_doc set data = e.prev, version = d.version + 1, updated_at = now() where key = p_key;
  insert into pp_log (who, area, note) values (p_who, 'tournament', 'Undo: ' || e.note);
  return e.note;
end $$;

create or replace function pp_admin_log(p_password text)
returns table (id bigint, at timestamptz, who text, area text, note text, undone boolean)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  return query select l.id, l.at, l.who, l.area, l.note, l.undone from pp_log l order by l.id desc limit 500;
end $$;

-- Replace the contestant list. Contestants left off the list are hidden (never deleted),
-- so a mistaken removal can be undone by adding them back.
create or replace function pp_admin_set_contestants(p_password text, p_who text, p_list jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare x jsonb; i int := 0;
begin
  perform pp_require_admin(p_password);
  update pp_contestant set removed = true, updated_at = now()
   where removed = false and id not in (select e->>'id' from jsonb_array_elements(p_list) e);
  for x in select * from jsonb_array_elements(p_list) loop
    insert into pp_contestant (id, name, judge, sort, removed)
    values (x->>'id', trim(x->>'name'), nullif(x->>'judge', '')::int, i, false)
    on conflict (id) do update set name = excluded.name, judge = excluded.judge, sort = excluded.sort, removed = false, updated_at = now();
    i := i + 1;
  end loop;
  insert into pp_log (who, area, note) values (p_who, 'contest', 'Saved ' || i || ' contestants and judge assignments');
end $$;

-- Save a photo or logo. Passing null clears it (stored as empty).
create or replace function pp_admin_set_photo(p_password text, p_id text, p_data text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  insert into pp_photo (id, data) values (p_id, coalesce(p_data, ''))
  on conflict (id) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function pp_admin_set_count(p_password text, p_who text, p_id text, p_main numeric, p_eatoff numeric)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare c pp_contestant;
begin
  perform pp_require_admin(p_password);
  select * into c from pp_contestant where id = p_id for update;
  if not found then raise exception 'Contestant not found'; end if;
  update pp_contestant set
    main   = case when p_main is null then main else least(99, greatest(0, round(p_main * 2) / 2)) end,
    eatoff = case when p_eatoff is null then eatoff else least(99, greatest(0, round(p_eatoff * 2) / 2)) end,
    updated_at = now()
  where id = p_id;
  insert into pp_log (who, area, note) values (p_who, 'contest',
    'Admin set ' || c.name || ': ' || c.main || ' → ' || coalesce(round(p_main * 2) / 2, c.main)
    || case when p_eatoff is not null then ' (eat-off ' || c.eatoff || ' → ' || round(p_eatoff * 2) / 2 || ')' else '' end);
end $$;

-- p_action: start | pause | reset | eatoff | lock | unlock
create or replace function pp_admin_timer(p_password text, p_who text, p_action text, p_eat_ms int, p_chew_ms int, p_ids jsonb)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare t pp_timer;
begin
  perform pp_require_admin(p_password);
  select * into t from pp_timer where id = 1 for update;
  if p_action = 'start' then
    if not t.running then
      update pp_timer set started_at = clock_timestamp() - make_interval(secs => t.elapsed_ms / 1000.0), running = true, updated_at = now() where id = 1;
    end if;
  elsif p_action = 'pause' then
    if t.running then
      update pp_timer set elapsed_ms = least(pp_elapsed(t), 2147483647)::int, running = false, updated_at = now() where id = 1;
    end if;
  elsif p_action = 'reset' then
    update pp_timer set mode = 'main', eat_ms = coalesce(p_eat_ms, 480000), chew_ms = coalesce(p_chew_ms, 30000),
      started_at = null, elapsed_ms = 0, running = false, locked = false, updated_at = now() where id = 1;
  elsif p_action = 'eatoff' then
    update pp_contestant set in_eatoff = (id in (select jsonb_array_elements_text(coalesce(p_ids, '[]'::jsonb)))), eatoff = 0, updated_at = now() where true;
    update pp_timer set mode = 'eatoff', eat_ms = coalesce(p_eat_ms, 60000), chew_ms = coalesce(p_chew_ms, 30000),
      started_at = null, elapsed_ms = 0, running = false, locked = false, updated_at = now() where id = 1;
  elsif p_action = 'lock' then
    update pp_timer set locked = true, updated_at = now() where id = 1;
  elsif p_action = 'unlock' then
    update pp_timer set locked = false, updated_at = now() where id = 1;
  else
    raise exception 'Unknown timer action %', p_action;
  end if;
  insert into pp_log (who, area, note) values (p_who, 'contest', 'Timer: ' || p_action ||
    case when p_action = 'eatoff' then ' (' || jsonb_array_length(coalesce(p_ids, '[]'::jsonb)) || ' eaters)' else '' end);
end $$;

create or replace function pp_admin_judge_codes(p_password text)
returns table (judge int, code text) language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  return query select j.judge_no, j.code from pp_judge j order by j.judge_no;
end $$;

create or replace function pp_admin_new_judge_code(p_password text, p_judge int)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v text := pp_new_code();
begin
  perform pp_require_admin(p_password);
  update pp_judge set code = v where judge_no = p_judge;
  return v;
end $$;

create or replace function pp_admin_reset_contest(p_password text, p_who text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  update pp_contestant set main = 0, eatoff = 0, in_eatoff = false, updated_at = now() where true;
  update pp_timer set mode = 'main', eat_ms = 480000, chew_ms = 30000, started_at = null, elapsed_ms = 0,
    running = false, locked = false, updated_at = now() where id = 1;
  update pp_doc set data = jsonb_set(data, '{results}', '{"published": false}'), version = version + 1, updated_at = now() where key = 'bec';
  insert into pp_log (who, area, note) values (p_who, 'contest', 'Reset contest: all counts to 0, timer reset');
end $$;

-- ---------- Permissions ----------------------------------------------
-- Internal helpers can't be called from the browser.
revoke execute on function pp_require_admin(text) from public, anon, authenticated;
revoke execute on function pp_judges_open() from public, anon, authenticated;
revoke execute on function pp_new_code() from public, anon, authenticated;

-- ---------- Seed rows -------------------------------------------------
insert into pp_doc (key, data) values
  ('tourney', '{"teams":[],"format":{"type":"rr_bracket","pools":1,"advance":4},"schedule":{"start":"10:00","gameMin":25,"gapMin":5,"breakStart":"14:00","breakMin":30},"games":[],"bracket":{"started":false,"seeds":[]},"manualOrder":{},"champion":null}'),
  ('bec', '{"judges":{"1":"","2":"","3":""},"results":{"published":false}}')
on conflict (key) do nothing;

insert into pp_timer (id) values (1) on conflict (id) do nothing;

insert into pp_judge (judge_no, code)
select n, pp_new_code() from generate_series(1, 3) n
on conflict (judge_no) do nothing;

-- ↓↓↓ CHANGE THE PASSWORD BELOW BEFORE RUNNING ↓↓↓
insert into pp_admin (id, password_hash)
values (1, crypt('REPLACE_WITH_ADMIN_PASSWORD', gen_salt('bf')))
on conflict (id) do update set password_hash = excluded.password_hash;


-- ===================== PINs (same as upgrade-pins.sql) =====================

-- Refs / score-keepers: can enter scores for games, nothing else.
create table if not exists pp_ref (
  ref_no int primary key check (ref_no between 1 and 20),
  name   text not null default '',
  pin    text not null unique
);
alter table pp_ref enable row level security;   -- no read policy: the public key can't see PINs

-- Small delay on a wrong PIN, so guessing is slow.
create or replace function pp_pin_fail()
returns void language plpgsql volatile set search_path = public as $$
begin perform pg_sleep(0.6); end $$;

-- ---------- Admin: change the admin PIN ----------
create or replace function pp_admin_set_password(p_password text, p_new text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  if length(coalesce(trim(p_new), '')) < 4 then raise exception 'PIN must be at least 4 characters'; end if;
  update pp_admin set password_hash = crypt(trim(p_new), gen_salt('bf')) where id = 1;
  insert into pp_log (who, area, note) values ('Admin', 'pins', 'Changed the admin PIN');
end $$;

-- ---------- Admin: set a judge's PIN (also works as their link code) ----------
create or replace function pp_admin_set_judge_code(p_password text, p_judge int, p_code text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  if length(coalesce(trim(p_code), '')) < 4 then raise exception 'PIN must be at least 4 characters'; end if;
  if exists (select 1 from pp_judge where code = trim(p_code) and judge_no <> p_judge)
     or exists (select 1 from pp_ref where pin = trim(p_code)) then
    raise exception 'That PIN is already used by someone else';
  end if;
  update pp_judge set code = trim(p_code) where judge_no = p_judge;
  insert into pp_log (who, area, note) values ('Admin', 'pins', 'Set PIN for Judge ' || p_judge);
end $$;

-- ---------- Admin: refs ----------
create or replace function pp_admin_refs(p_password text)
returns table (ref_no int, name text, pin text) language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  return query select r.ref_no, r.name, r.pin from pp_ref r order by r.ref_no;
end $$;

-- p_pin null or '' removes the ref.
create or replace function pp_admin_set_ref(p_password text, p_ref int, p_name text, p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform pp_require_admin(p_password);
  if coalesce(trim(p_pin), '') = '' then
    delete from pp_ref where ref_no = p_ref;
    insert into pp_log (who, area, note) values ('Admin', 'pins', 'Removed ref ' || p_ref);
    return;
  end if;
  if length(trim(p_pin)) < 4 then raise exception 'PIN must be at least 4 characters'; end if;
  if exists (select 1 from pp_ref where pin = trim(p_pin) and ref_no <> p_ref)
     or exists (select 1 from pp_judge where code = trim(p_pin)) then
    raise exception 'That PIN is already used by someone else';
  end if;
  insert into pp_ref (ref_no, name, pin) values (p_ref, coalesce(trim(p_name), ''), trim(p_pin))
  on conflict (ref_no) do update set name = excluded.name, pin = excluded.pin;
  insert into pp_log (who, area, note) values ('Admin', 'pins', 'Set PIN for ref ' || p_ref || coalesce(' (' || nullif(trim(p_name), '') || ')', ''));
end $$;

-- ---------- Ref functions ----------
create or replace function pp_ref_whoami(p_pin text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare r pp_ref;
begin
  select * into r from pp_ref where pin = trim(coalesce(p_pin, ''));
  if not found then perform pp_pin_fail(); return null; end if;
  return json_build_object('ref', r.ref_no, 'name', r.name);
end $$;

-- Refs can enter a final score for a game whose two teams are known and that
-- has no final score yet. Fixing a final score is admin-only.
-- Returns {ok, version} or {ok:false, error: bad_pin|not_found|not_ready|already_final|tie|invalid}
create or replace function pp_ref_score(p_pin text, p_game text, p_sa int, p_sb int)
returns json language plpgsql security definer set search_path = public as $$
declare r pp_ref; d pp_doc; g jsonb; idx int;
begin
  select * into r from pp_ref where pin = trim(coalesce(p_pin, ''));
  if not found then perform pp_pin_fail(); return json_build_object('ok', false, 'error', 'bad_pin'); end if;
  if p_sa is null or p_sb is null or p_sa < 0 or p_sb < 0 or p_sa > 199 or p_sb > 199 then
    return json_build_object('ok', false, 'error', 'invalid');
  end if;
  select * into d from pp_doc where key = 'tourney' for update;
  select e.value, e.ordinality - 1 into g, idx
    from jsonb_array_elements(d.data->'games') with ordinality e where e.value->>'id' = p_game;
  if g is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if coalesce(g->>'a', '') = '' or coalesce(g->>'b', '') = '' then return json_build_object('ok', false, 'error', 'not_ready'); end if;
  if coalesce((g->>'final')::boolean, false) then return json_build_object('ok', false, 'error', 'already_final'); end if;
  if g->>'stage' = 'br' and p_sa = p_sb then return json_build_object('ok', false, 'error', 'tie'); end if;
  insert into pp_log (who, area, note, doc_key, prev, prev_version)
  values (coalesce(nullif(r.name, ''), 'Ref ' || r.ref_no) || ' (ref)', 'tournament',
          'Game ' || coalesce(g->>'n', '?') || ': ' || p_sa || ' – ' || p_sb, 'tourney', d.data, d.version);
  update pp_doc set
    data = jsonb_set(d.data, array['games', idx::text], g || jsonb_build_object('sa', p_sa, 'sb', p_sb, 'final', true)),
    version = d.version + 1, updated_at = now()
  where key = 'tourney';
  return json_build_object('ok', true, 'version', d.version + 1);
end $$;

-- Judges can sign in with a PIN too (same check as the link code, plus the slow-down).
create or replace function pp_judge_whoami(p_code text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  select judge_no into v from pp_judge where code = trim(coalesce(p_code, ''));
  if v is null then perform pp_pin_fail(); return null; end if;
  return json_build_object('judge', v);
end $$;

revoke execute on function pp_pin_fail() from public, anon, authenticated;
