-- Kör: supabase/tests/run.sh (efter de andra). Varje kontroll kastar vid fel.
\set ON_ERROR_STOP 1
\o /dev/null
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FEL: %', what; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'timer-gm@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'timer-p1@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'timer-p2@example.test');

-- Anon/authenticated kommer inte åt funktionerna
select pg_temp.check(not has_function_privilege('anon', 'public.game_due_rounds(bigint)', 'execute'), 'anon due');
select pg_temp.check(not has_function_privilege('authenticated', 'public.game_user_rounds(uuid)', 'execute'), 'auth user_rounds');
select pg_temp.check(not has_function_privilege('authenticated', 'public.game_round_settings_save(uuid, boolean, integer)', 'execute'), 'auth settings');

set role service_role;
select public.game_create_campaign('00000000-0000-0000-0000-0000000000c9', 'Timer', '00000000-0000-0000-0000-0000000000c1',
  '{"round": 1, "maxRounds": 8, "phase": "submission"}', 'seed', 1000000) as cid \gset
select public.game_assign_member(:'cid', '00000000-0000-0000-0000-0000000000c2', 'player', 'player-1', null);
select public.game_assign_member(:'cid', '00000000-0000-0000-0000-0000000000c3', 'player', 'player-2', null);

-- Nya kampanjer: automatisk upplösning, 72 timmar
select pg_temp.check(public.game_round_settings(:'cid') = '{"autoResolve": true, "roundHours": 72}', 'standard');

-- Före deadline och ingen har låst: inte redo
select pg_temp.check(not public.game_due_rounds(999999) @> to_jsonb(:'cid'::text), 'inte redo');
-- Deadline passerad: redo
select pg_temp.check(public.game_due_rounds(1000000) @> to_jsonb(:'cid'::text), 'deadline');

-- Alla kopplade spelare låsta: redo före deadline
select public.game_save_submission(:'cid', 1, 'player-1', '{"locked": true}');
select pg_temp.check(not public.game_due_rounds(0) @> to_jsonb(:'cid'::text), 'en av två låst');
select public.game_save_submission(:'cid', 1, 'player-2', '{"locked": false}');
select pg_temp.check(not public.game_due_rounds(0) @> to_jsonb(:'cid'::text), 'olåst lista');
select public.game_save_submission(:'cid', 1, 'player-2', '{"locked": true}');
select pg_temp.check(public.game_due_rounds(0) @> to_jsonb(:'cid'::text), 'alla låsta');

-- Startsidan: egen rond och egen lista
select pg_temp.check(public.game_user_rounds('00000000-0000-0000-0000-0000000000c2') -> :'cid' @>
  '{"round": 1, "maxRounds": 8, "status": "open", "deadline": 1000000, "submitted": true, "locked": true}', 'user rounds');
select pg_temp.check(public.game_user_rounds('00000000-0000-0000-0000-0000000000c1') -> :'cid' @>
  '{"submitted": false, "locked": false}', 'gm utan spelare');

-- Av: aldrig redo
select pg_temp.check(public.game_round_settings_save(:'cid', false, 24), 'spara');
select pg_temp.check(public.game_round_settings(:'cid') = '{"autoResolve": false, "roundHours": 24}', 'sparat');
select pg_temp.check(not public.game_due_rounds(9999999999) @> to_jsonb(:'cid'::text), 'av');
select public.game_round_settings_save(:'cid', true, 24);

-- Stängd rond: inte redo
select public.game_close_round(:'cid', 1);
select pg_temp.check(not public.game_due_rounds(9999999999) @> to_jsonb(:'cid'::text), 'stängd');
select pg_temp.check(public.game_user_rounds('00000000-0000-0000-0000-0000000000c2') -> :'cid' ->> 'status' = 'closed', 'stängd i listan');

-- Ogiltig längd
do $$ begin
  perform public.game_round_settings_save('00000000-0000-0000-0000-0000000000c9', true, 0);
  raise exception 'FEL: 0 timmar accepterades';
exception when check_violation then null;
end $$;
select pg_temp.check(not public.game_round_settings_save('00000000-0000-0000-0000-000000000000', true, 5), 'okänd kampanj');
reset role;
\echo 'OK: alla kontroller i round_timer.test.sql'
