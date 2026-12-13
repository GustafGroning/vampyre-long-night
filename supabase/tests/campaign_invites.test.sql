-- Kör: supabase/tests/run.sh (efter de andra). Varje kontroll kastar vid fel.
\set ON_ERROR_STOP 1
\o /dev/null
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FEL: %', what; end if; end $$;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'invitegm@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'invited@example.test');

set role service_role;
select public.game_create_lobby('00000000-0000-0000-0000-0000000000c9', 'Invites', '00000000-0000-0000-0000-0000000000c1',
  '{"seats": []}') as cid \gset

-- Ingen länk från början
select pg_temp.check(public.game_invite_get(:'cid') is null, 'ingen länk');
select pg_temp.check(public.game_invite_lookup('0123456789abcdef0123456789abcdef') is null, 'okänd länk');

-- Skapa, slå upp
select public.game_invite_set(:'cid', '0123456789abcdef0123456789abcdef', '00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(public.game_invite_get(:'cid') = '0123456789abcdef0123456789abcdef', 'länk sparad');
select pg_temp.check(public.game_invite_lookup('0123456789abcdef0123456789abcdef')
  = jsonb_build_object('campaignId', :'cid'::uuid, 'name', 'Invites'), 'lookup');

-- Byt: den gamla slutar gälla
select public.game_invite_set(:'cid', 'fedcba9876543210fedcba9876543210', '00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(public.game_invite_lookup('0123456789abcdef0123456789abcdef') is null, 'gammal länk ogiltig');
select pg_temp.check((public.game_invite_lookup('fedcba9876543210fedcba9876543210') ->> 'name') = 'Invites', 'ny länk');

-- För kort token nekas
do $$ begin
  begin perform public.game_invite_set('00000000-0000-0000-0000-0000000000c9', 'short', '00000000-0000-0000-0000-0000000000c1');
    raise exception 'FEL: kort token sparades';
  exception when check_violation then null; end;
end $$;

-- Återkalla
select public.game_invite_set(:'cid', null, '00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(public.game_invite_get(:'cid') is null, 'återkallad');
select pg_temp.check(public.game_invite_lookup('fedcba9876543210fedcba9876543210') is null, 'återkallad lookup');
select public.game_invite_set(:'cid', 'aaaabbbbccccddddaaaabbbbccccdddd', '00000000-0000-0000-0000-0000000000c1');
reset role;

-- Spelare kommer inte åt tabellen eller funktionerna
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
do $$ begin
  begin perform 1 from public.game_campaign_invites; raise exception 'LÄCKA: game_campaign_invites';
  exception when insufficient_privilege then null; end;
  begin perform public.game_invite_lookup('aaaabbbbccccddddaaaabbbbccccdddd'); raise exception 'LÄCKA: invite_lookup';
  exception when insufficient_privilege then null; end;
  begin perform public.game_invite_get('00000000-0000-0000-0000-0000000000c9'); raise exception 'LÄCKA: invite_get';
  exception when insufficient_privilege then null; end;
  begin perform public.game_invite_set('00000000-0000-0000-0000-0000000000c9', null, '00000000-0000-0000-0000-0000000000c2'); raise exception 'LÄCKA: invite_set';
  exception when insufficient_privilege then null; end;
  begin perform public.game_delete_lobby('00000000-0000-0000-0000-0000000000c9'); raise exception 'LÄCKA: delete_lobby';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- En startad kampanj kan inte tas bort; en lobby kan, med länk och medlemmar
set role service_role;
select public.game_create_lobby('00000000-0000-0000-0000-0000000000c8', 'Started', '00000000-0000-0000-0000-0000000000c1',
  '{"seats": []}');
select pg_temp.check(public.game_start_campaign('00000000-0000-0000-0000-0000000000c8', 1, '{"round": 1, "phase": "submission"}', 's', 1000, '{}'), 'start');
select pg_temp.check(not public.game_delete_lobby('00000000-0000-0000-0000-0000000000c8'), 'startad tas inte bort');
select pg_temp.check(public.game_delete_lobby(:'cid'), 'delete lobby');
select pg_temp.check(not public.game_delete_lobby(:'cid'), 'redan borta');
reset role;
select pg_temp.check(not exists (select 1 from public.game_campaign_invites), 'cascade länk');
select pg_temp.check(not exists (select 1 from public.campaign_members where campaign_id = :'cid'), 'cascade medlemmar');
select pg_temp.check(not exists (select 1 from public.game_lobbies where campaign_id = :'cid'), 'cascade lobby');
\echo 'OK: alla kontroller i campaign_invites.test.sql'
