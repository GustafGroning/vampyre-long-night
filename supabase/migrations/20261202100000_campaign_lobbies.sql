-- Kampanjens lobby: GM ger titlar, spelarna väljer vampyr, GM startar
-- (docs/backend/campaign-lobby-plan.md, beslut P21–P26).
-- Som spelservern i övrigt: RLS utan policyer och RPC bara för service_role (P11).

create table public.game_lobbies (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  -- Motorns CampaignLobby (titlar per användare och valda vampyrer).
  lobby jsonb not null,
  -- Räknas upp vid varje sparning (optimistisk låsning).
  revision integer not null default 1,
  -- Satt när kampanjen startats; lobbyn ändras inte därefter.
  started_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.game_lobbies enable row level security;
revoke all on public.game_lobbies from public, anon, authenticated;
grant all on public.game_lobbies to service_role;

-- Kampanjen i lobbyläge: status 'setup', ingen state än. Skaparen blir gm.
create or replace function public.game_create_lobby(_id uuid, _name text, _created_by uuid, _lobby jsonb)
  returns uuid
  language plpgsql security definer set search_path = public
  as $$
  begin
    insert into public.campaigns (id, name, created_by, status, current_round)
      values (_id, _name, _created_by, 'setup', 0);
    insert into public.campaign_members (campaign_id, user_id, role) values (_id, _created_by, 'gm');
    insert into public.game_lobbies (campaign_id, lobby) values (_id, _lobby);
    return _id;
  end;
  $$;

create or replace function public.game_lobby_get(_campaign uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select jsonb_build_object('lobby', lobby, 'revision', revision, 'started', started_at is not null)
    from public.game_lobbies where campaign_id = _campaign
  $$;

-- false = någon annan sparade emellan, eller kampanjen har startat.
create or replace function public.game_lobby_save(_campaign uuid, _lobby jsonb, _expected_revision integer)
  returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_lobbies
      set lobby = _lobby, revision = revision + 1, updated_at = now()
      where campaign_id = _campaign and revision = _expected_revision and started_at is null;
    return found;
  end;
  $$;

-- Startar kampanjen atomiskt: lobbyn låses, state och första ronden sparas,
-- kampanjen blir aktiv och varje medlem får sitt spelar-id (_players: {userId: playerId}).
create or replace function public.game_start_campaign(
  _campaign uuid, _expected_revision integer, _state jsonb, _seed text, _deadline_ms bigint, _players jsonb
) returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_lobbies set started_at = now(), revision = revision + 1, updated_at = now()
      where campaign_id = _campaign and revision = _expected_revision and started_at is null;
    if not found then return false; end if;

    insert into public.game_states (campaign_id, state) values (_campaign, _state);
    insert into public.game_rounds (campaign_id, round, seed, deadline)
      values (_campaign, (_state ->> 'round')::int, _seed, public.game_ts(_deadline_ms));
    update public.campaigns set status = 'active', current_round = (_state ->> 'round')::int, updated_at = now()
      where id = _campaign;
    update public.campaign_members m set player_id = _players ->> m.user_id::text
      where m.campaign_id = _campaign and _players ? m.user_id::text;
    return true;
  end;
  $$;

-- Medlemmarna med e-post, för GM:s lobbylista.
create or replace function public.game_campaign_members(_campaign uuid) returns jsonb
  language sql stable security definer set search_path = public, auth
  as $$
    select coalesce(jsonb_agg(jsonb_build_object(
      'userId', m.user_id, 'email', u.email, 'displayName', m.display_name, 'role', m.role
    ) order by m.joined_at, m.user_id), '[]'::jsonb)
    from public.campaign_members m left join auth.users u on u.id = m.user_id
    where m.campaign_id = _campaign
  $$;

-- Kampanjlistan får 'stage': lobby (status setup) eller game (P22).
create or replace function public.game_user_campaigns(_user uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select coalesce(jsonb_agg(jsonb_build_object(
      'campaignId', c.id, 'name', c.name, 'role', m.role, 'playerId', m.player_id,
      'stage', case when c.status = 'setup' then 'lobby' else 'game' end
    ) order by c.created_at, c.id), '[]'::jsonb)
    from public.campaign_members m join public.campaigns c on c.id = m.campaign_id
    where m.user_id = _user
  $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.game_create_lobby(uuid, text, uuid, jsonb)',
    'public.game_lobby_get(uuid)',
    'public.game_lobby_save(uuid, jsonb, integer)',
    'public.game_start_campaign(uuid, integer, jsonb, text, bigint, jsonb)',
    'public.game_campaign_members(uuid)',
    'public.game_user_campaigns(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
