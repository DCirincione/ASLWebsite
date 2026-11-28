-- =====================================================================
-- Powder Puff + BEC — UPGRADE: PINs for admin, judges and refs
-- Run once in Supabase → SQL Editor (after schema.sql). Safe to re-run.
-- Nothing here changes existing data: the admin password keeps working
-- (it IS the admin PIN until you change it in Admin → PINs), and the
-- judges' current link codes keep working until you set PINs.
-- =====================================================================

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
