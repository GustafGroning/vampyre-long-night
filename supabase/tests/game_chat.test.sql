-- Kör: supabase/tests/run.sh (efter campaign_lobbies.test.sql). Varje kontroll kastar vid fel.
\set ON_ERROR_STOP 1
\o /dev/null
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FEL: %', what; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'chatgm@example.test'),
  ('00000000-0000-0000-0000-0000000000e2', 'c1@example.test'),
  ('00000000-0000-0000-0000-0000000000e3', 'c2@example.test');

set role service_role;
select public.game_create_campaign('00000000-0000-0000-0000-0000000000f1', 'Chat', '00000000-0000-0000-0000-0000000000e1',
  '{"round": 1, "phase": "submission"}', 's', 1000);
select public.game_assign_member('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e2', 'player', 'player-1', null);
select public.game_assign_member('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e3', 'player', 'player-2', null);
\set cid '00000000-0000-0000-0000-0000000000f1'
\set p1 '00000000-0000-0000-0000-0000000000e2'
\set p2 '00000000-0000-0000-0000-0000000000e3'

-- Medlemmarna har spelar-id (för ringklockan).
select pg_temp.check(public.game_campaign_members(:'cid') @> '[{"userId": "00000000-0000-0000-0000-0000000000e2", "playerId": "player-1"}]', 'members playerId');

-- Skapa; samma grupp i annan ordning är en dubblett (C3).
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a1', :'cid', 'group', '["player-2","player-1"]', null, :'p1', 2000, null)
  = '{"created": true}', 'create');
select pg_temp.check((select members from public.game_chat_channels where id = '00000000-0000-0000-0000-0000000001a1') = '{player-1,player-2}', 'sorterade medlemmar');
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a2', :'cid', 'gm', '["player-1","player-2","player-1"]', 'X', :'p2', 2000, null)
  = '{"created": false, "existingId": "00000000-0000-0000-0000-0000000001a1"}', 'dubblett');
-- Combat skapas alltid (C4), två gånger.
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a3', :'cid', 'combat', '["player-1","player-2"]', null, :'p1', 3000, null)
  = '{"created": true}', 'combat 1');
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a4', :'cid', 'combat', '["player-1","player-2"]', null, :'p1', 3000, null)
  = '{"created": true}', 'combat 2');
-- Automatisk combat-chatt (C15): en per strid.
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a5', :'cid', 'combat', '["player-1","player-2"]', 'Combat in X', :'p1', 3000, 'combat-1')
  = '{"created": true}', 'combat med id');
select pg_temp.check(public.game_chat_create('00000000-0000-0000-0000-0000000001a6', :'cid', 'combat', '["player-1","player-2"]', null, :'p1', 3000, 'combat-1')
  = '{"created": false, "existingId": "00000000-0000-0000-0000-0000000001a5"}', 'samma strid igen');
select pg_temp.check(public.game_chat_channel_get(:'cid', '00000000-0000-0000-0000-0000000001a5') ->> 'combatId' = 'combat-1', 'combatId');
-- Ask the GM: en per spelare, idempotent.
select public.game_chat_ensure_ask_gm(:'cid', '["player-1","player-2"]', 4000);
select public.game_chat_ensure_ask_gm(:'cid', '["player-1","player-2"]', 4000);
select pg_temp.check((select count(*) from public.game_chat_channels where campaign_id = :'cid' and kind = 'ask_gm') = 2, 'ask_gm');
select pg_temp.check(jsonb_array_length(public.game_chat_channels_list(:'cid', :'p1')) = 6, 'lista');

-- Meddelanden, olästa och läsmarkör.
select public.game_chat_post('00000000-0000-0000-0000-0000000001a1', :'p1', 'player-1', 'One', 'hello', 5000) as m1 \gset
select pg_temp.check((:'m1'::jsonb ->> 'at')::bigint = 5000 and :'m1'::jsonb ->> 'authorName' = 'One', 'post');
select public.game_chat_post('00000000-0000-0000-0000-0000000001a1', :'p2', 'player-2', 'Two', 'hi', 6000) as m2 \gset
select pg_temp.check((public.game_chat_channel_get(:'cid', '00000000-0000-0000-0000-0000000001a1') ->> 'lastMessageAt')::bigint = 6000, 'lastMessageAt');
select pg_temp.check((select (c ->> 'unread')::int from jsonb_array_elements(public.game_chat_channels_list(:'cid', :'p1')) c
  where c ->> 'id' = '00000000-0000-0000-0000-0000000001a1') = 1, 'olästa p1');
select public.game_chat_mark_read('00000000-0000-0000-0000-0000000001a1', :'p1', (:'m2'::jsonb ->> 'id')::bigint);
select public.game_chat_mark_read('00000000-0000-0000-0000-0000000001a1', :'p1', (:'m1'::jsonb ->> 'id')::bigint);
select pg_temp.check((select (c ->> 'unread')::int from jsonb_array_elements(public.game_chat_channels_list(:'cid', :'p1')) c
  where c ->> 'id' = '00000000-0000-0000-0000-0000000001a1') = 0, 'markören går inte bakåt');
select pg_temp.check(jsonb_array_length(public.game_chat_messages_list('00000000-0000-0000-0000-0000000001a1', null, null, 1)) = 1
  and public.game_chat_messages_list('00000000-0000-0000-0000-0000000001a1', null, null, 1) -> 0 ->> 'body' = 'hi', 'senaste');
select pg_temp.check(public.game_chat_messages_list('00000000-0000-0000-0000-0000000001a1', (:'m1'::jsonb ->> 'id')::bigint, null, 10) -> 0 ->> 'body' = 'hi', 'after');
select pg_temp.check(public.game_chat_messages_list('00000000-0000-0000-0000-0000000001a1', null, (:'m2'::jsonb ->> 'id')::bigint, 10) -> 0 ->> 'body' = 'hello', 'before');

-- Avslutad combat-chatt tar inte emot meddelanden (C5).
select pg_temp.check(public.game_chat_close('00000000-0000-0000-0000-0000000001a3', 7000), 'close');
select pg_temp.check(not public.game_chat_close('00000000-0000-0000-0000-0000000001a3', 7000), 'close igen');
select pg_temp.check(public.game_chat_post('00000000-0000-0000-0000-0000000001a3', :'p1', 'player-1', 'One', 'x', 8000) is null, 'stängd');
select pg_temp.check(public.game_chat_channel_get(:'cid', '00000000-0000-0000-0000-0000000001a3') ->> 'closedAt' = '7000', 'closedAt');
-- Fel kampanj = finns inte.
select pg_temp.check(public.game_chat_channel_get('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000001a1') is null, 'fel kampanj');
reset role;

-- Spelare och anon kommer inte åt chattarna (P11).
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
do $$ begin
  begin perform * from public.game_chat_messages; raise exception 'LÄCKA: game_chat_messages';
  exception when insufficient_privilege then null; end;
  begin perform * from public.game_chat_channels; raise exception 'LÄCKA: game_chat_channels';
  exception when insufficient_privilege then null; end;
  begin perform * from public.game_chat_reads; raise exception 'LÄCKA: game_chat_reads';
  exception when insufficient_privilege then null; end;
  begin perform public.game_chat_messages_list('00000000-0000-0000-0000-0000000001a1', null, null, 10); raise exception 'LÄCKA: game_chat_messages_list';
  exception when insufficient_privilege then null; end;
  begin perform public.game_chat_post('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000000e2', 'player-1', 'x', 'x', 1); raise exception 'LÄCKA: game_chat_post';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Realtime: en inloggad ser bara sin egen inbox (C8).
insert into realtime.messages (topic, extension, event, payload, private) values
  ('inbox:00000000-0000-0000-0000-0000000000e2', 'broadcast', 'chat', '{}', true),
  ('inbox:00000000-0000-0000-0000-0000000000e3', 'broadcast', 'chat', '{}', true);
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
set realtime.topic = 'inbox:00000000-0000-0000-0000-0000000000e2';
-- Realtime kontrollerar policyn med ämnet man vill gå med i (realtime.topic()), inte radens innehåll.
select pg_temp.check((select count(*) from realtime.messages) = 2, 'egen inbox');
set realtime.topic = 'inbox:00000000-0000-0000-0000-0000000000e3';
select pg_temp.check((select count(*) from realtime.messages) = 0, 'annans inbox');
set realtime.topic = 'all';
select pg_temp.check((select count(*) from realtime.messages) = 0, 'annat ämne');
reset role;
set role anon;
set realtime.topic = 'inbox:00000000-0000-0000-0000-0000000000e2';
select pg_temp.check((select count(*) from realtime.messages) = 0, 'anon');
reset role;
\echo 'OK: alla kontroller i game_chat.test.sql'
