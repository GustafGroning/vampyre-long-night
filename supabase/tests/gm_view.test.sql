-- Kör: supabase/tests/run.sh (efter de andra). Varje kontroll kastar vid fel.
\set ON_ERROR_STOP 1
\o /dev/null
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FEL: %', what; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'gmview@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'kickme@example.test');

set role service_role;
select public.game_create_campaign('00000000-0000-0000-0000-0000000000f1', 'GM', '00000000-0000-0000-0000-0000000000e1',
  '{"round": 1, "phase": "submission"}', 'seed', 1000000) as cid \gset
select public.game_assign_member(:'cid', '00000000-0000-0000-0000-0000000000e2', 'player', 'player-1', null);

-- Medlemmarna har spelar-id
select pg_temp.check(public.game_campaign_members(:'cid') @> '[{"email": "kickme@example.test", "playerId": "player-1"}]', 'members playerId');

-- Granskning sparas bara när ronden är stängd
select pg_temp.check(not public.game_round_review_save(:'cid', 1, '{"struck": []}'), 'review i öppen rond');
select pg_temp.check((public.game_load(:'cid') -> 'round' -> 'review') = 'null', 'ingen review');
select pg_temp.check(public.game_close_round(:'cid', 1), 'close');
select pg_temp.check(public.game_round_review_save(:'cid', 1, '{"struck": ["player-1#0"], "adjustments": []}'), 'review');
select pg_temp.check((public.game_load(:'cid') -> 'round' -> 'review' -> 'struck' ->> 0) = 'player-1#0', 'review i load');

-- Öppna igen med ny deadline; granskningen finns kvar
select pg_temp.check(public.game_reopen_round_until(:'cid', 1, 5000000), 'reopen until');
select pg_temp.check((public.game_load(:'cid') -> 'round' ->> 'deadline') = '5000000', 'ny deadline');
select pg_temp.check((public.game_load(:'cid') -> 'round' ->> 'status') = 'open', 'öppen');
select pg_temp.check(not public.game_reopen_round_until(:'cid', 1, 6000000), 'reopen av öppen rond');

-- State sparas med versionskontroll
select pg_temp.check(not public.game_save_state(:'cid', 99, '{"round": 1, "phase": "submission", "x": 1}'), 'fel version');
select pg_temp.check(public.game_save_state(:'cid', 1, '{"round": 1, "phase": "submission", "x": 1}'), 'save state');
select pg_temp.check((public.game_load(:'cid') ->> 'version') = '2', 'version 2');

-- Sparka: spelare kan tas bort, GM inte
select pg_temp.check(not public.game_remove_member(:'cid', '00000000-0000-0000-0000-0000000000e1'), 'gm kan inte sparkas');
select pg_temp.check(public.game_remove_member(:'cid', '00000000-0000-0000-0000-0000000000e2'), 'kick');
select pg_temp.check(public.game_membership(:'cid', '00000000-0000-0000-0000-0000000000e2') is null, 'borta');
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  begin perform public.game_round_review_save('00000000-0000-0000-0000-0000000000f1', 1, '{}'); raise exception 'LÄCKA: review_save';
  exception when insufficient_privilege then null; end;
  begin perform public.game_save_state('00000000-0000-0000-0000-0000000000f1', 2, '{}'); raise exception 'LÄCKA: save_state';
  exception when insufficient_privilege then null; end;
  begin perform public.game_remove_member('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1'); raise exception 'LÄCKA: remove_member';
  exception when insufficient_privilege then null; end;
  begin perform public.game_reopen_round_until('00000000-0000-0000-0000-0000000000f1', 1, 1); raise exception 'LÄCKA: reopen_until';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
\echo 'OK: alla kontroller i gm_view.test.sql'
