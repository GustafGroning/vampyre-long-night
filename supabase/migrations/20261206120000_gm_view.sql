-- GM-vyn (docs/ui/gm-view-plan.md, beslut G1–G12 i docs/decisions/gm.md).
--
-- Granskning av en rond: ronden stängs (status closed) och GM:s strykningar och
-- rättelser sparas på ronden (review). Upplösningen räknas om vid varje
-- förhandsvisning, så inget halvfärdigt resultat lagras (G2).
-- Additiv: en kolumn och nya funktioner. game_round_json och
-- game_campaign_members ersätts med versioner som returnerar mer.
-- Samma säkerhet som förut: bara service_role kör funktionerna (P11).

alter table public.game_rounds add column if not exists review jsonb;

-- Ronden med GM:s granskning (null om ingen).
create or replace function public.game_round_json(r public.game_rounds) returns jsonb
  language sql stable set search_path = public
  as $$
    select jsonb_build_object(
      'round', r.round, 'seed', r.seed, 'deadline', public.game_ms(r.deadline), 'status', r.status,
      'review', r.review)
  $$;

-- Medlemmarna får spelar-id, så att GM ser vem som spelar vilken vampyr.
create or replace function public.game_campaign_members(_campaign uuid) returns jsonb
  language sql stable security definer set search_path = public, auth
  as $$
    select coalesce(jsonb_agg(jsonb_build_object(
      'userId', m.user_id, 'email', u.email, 'displayName', m.display_name, 'role', m.role,
      'playerId', m.player_id
    ) order by m.joined_at, m.user_id), '[]'::jsonb)
    from public.campaign_members m left join auth.users u on u.id = m.user_id
    where m.campaign_id = _campaign
  $$;

-- GM:s strykningar och rättelser. Bara medan ronden granskas (closed).
create or replace function public.game_round_review_save(_campaign uuid, _round integer, _review jsonb)
  returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_rounds set review = _review
      where campaign_id = _campaign and round = _round and status = 'closed';
    return found;
  end;
  $$;

-- Öppnar en granskad rond igen med en ny deadline (G6).
create or replace function public.game_reopen_round_until(_campaign uuid, _round integer, _deadline_ms bigint)
  returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_rounds set status = 'open', closed_at = null, deadline = public.game_ts(_deadline_ms)
      where campaign_id = _campaign and round = _round and status = 'closed';
    return found;
  end;
  $$;

-- Sparar state utanför en upplösning (GM:s debattschema, G9), med versionskontroll.
create or replace function public.game_save_state(_campaign uuid, _expected_version integer, _state jsonb)
  returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_states set state = _state, version = version + 1, updated_at = now()
      where campaign_id = _campaign and version = _expected_version;
    return found;
  end;
  $$;

-- Sparkar en medlem (G11). Servern kontrollerar att det inte är en GM.
create or replace function public.game_remove_member(_campaign uuid, _user uuid) returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    delete from public.campaign_members where campaign_id = _campaign and user_id = _user and role <> 'gm';
    return found;
  end;
  $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.game_round_json(public.game_rounds)',
    'public.game_campaign_members(uuid)',
    'public.game_round_review_save(uuid, integer, jsonb)',
    'public.game_reopen_round_until(uuid, integer, bigint)',
    'public.game_save_state(uuid, integer, jsonb)',
    'public.game_remove_member(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
