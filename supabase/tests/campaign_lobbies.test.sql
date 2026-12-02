-- Kör: supabase/tests/run.sh (efter game_server.test.sql). Varje kontroll kastar vid fel.
\set ON_ERROR_STOP 1
\o /dev/null
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FEL: %', what; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'lobbygm@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'p1@example.test'),
  ('00000000-0000-0000-0000-0000000000d3', 'p2@example.test');

set role service_role;
select public.game_create_lobby('00000000-0000-0000-0000-0000000000a1', 'Lobby', '00000000-0000-0000-0000-0000000000d1',
  '{"seats": []}') as cid \gset
select pg_temp.check((select status from public.campaigns where id = :'cid') = 'setup', 'status setup');
select pg_temp.check(public.game_lobby_get(:'cid') = '{"lobby": {"seats": []}, "revision": 1, "started": false}', 'lobby_get');
select pg_temp.check(public.game_load(:'cid') is null, 'ingen state i lobbyn');
select pg_temp.check(public.game_user_campaigns('00000000-0000-0000-0000-0000000000d1') -> 0 ->> 'stage' = 'lobby', 'stage lobby');

-- Spelare läggs till utan spelar-id
select public.game_assign_member(:'cid', '00000000-0000-0000-0000-0000000000d2', 'player', null, 'P1');
select public.game_assign_member(:'cid', '00000000-0000-0000-0000-0000000000d3', 'player', null, null);
select pg_temp.check(jsonb_array_length(public.game_campaign_members(:'cid')) = 3, 'members');
select pg_temp.check(public.game_campaign_members(:'cid') @> '[{"email": "p1@example.test", "displayName": "P1", "role": "player"}]', 'members e-post');

-- Sparning med revision
select pg_temp.check(not public.game_lobby_save(:'cid', '{"seats": [1]}', 5), 'fel revision');
select pg_temp.check(public.game_lobby_save(:'cid', '{"seats": [1]}', 1), 'save');
select pg_temp.check((public.game_lobby_get(:'cid') ->> 'revision') = '2', 'revision 2');

-- Start: fel revision nekas, rätt revision startar
select pg_temp.check(not public.game_start_campaign(:'cid', 1, '{"round": 1, "phase": "submission"}', 's', 1000,
  '{"00000000-0000-0000-0000-0000000000d2": "player-1"}'), 'start fel revision');
select pg_temp.check(public.game_load(:'cid') is null, 'ingen state efter nekad start');
select pg_temp.check(public.game_start_campaign(:'cid', 2, '{"round": 1, "phase": "submission"}', 's', 1000,
  '{"00000000-0000-0000-0000-0000000000d2": "player-1", "00000000-0000-0000-0000-0000000000d3": "player-2"}'), 'start');
select pg_temp.check((public.game_load(:'cid') -> 'round' ->> 'round') = '1', 'första ronden');
select pg_temp.check((select status from public.campaigns where id = :'cid') = 'active', 'status active');
select pg_temp.check(public.game_membership(:'cid', '00000000-0000-0000-0000-0000000000d3') ->> 'playerId' = 'player-2', 'spelar-id');
select pg_temp.check(public.game_membership(:'cid', '00000000-0000-0000-0000-0000000000d1') ->> 'playerId' is null, 'gm utan spelare');
select pg_temp.check(public.game_user_campaigns('00000000-0000-0000-0000-0000000000d2') -> 0 ->> 'stage' = 'game', 'stage game');
select pg_temp.check((public.game_lobby_get(:'cid') ->> 'started')::boolean, 'started');
select pg_temp.check(not public.game_lobby_save(:'cid', '{}', 3), 'lobbyn låst efter start');
select pg_temp.check(not public.game_start_campaign(:'cid', 3, '{"round": 1}', 's', 1000, '{}'), 'dubbel start');
reset role;

-- Spelare och anon kommer inte åt lobbyn
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
do $$ begin
  begin perform * from public.game_lobbies; raise exception 'LÄCKA: game_lobbies';
  exception when insufficient_privilege then null; end;
  begin perform public.game_lobby_get('00000000-0000-0000-0000-0000000000a1'); raise exception 'LÄCKA: game_lobby_get';
  exception when insufficient_privilege then null; end;
  begin perform public.game_campaign_members('00000000-0000-0000-0000-0000000000a1'); raise exception 'LÄCKA: game_campaign_members';
  exception when insufficient_privilege then null; end;
  begin perform public.game_user_campaigns('00000000-0000-0000-0000-0000000000d2'); raise exception 'LÄCKA: game_user_campaigns';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
\echo 'OK: alla kontroller i campaign_lobbies.test.sql'
