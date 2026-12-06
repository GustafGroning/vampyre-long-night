-- In-game chattar (docs/backend/chat-plan.md, beslut C1–C14 i docs/decisions/chat.md).
-- Som spelservern i övrigt: RLS utan policyer och RPC bara för service_role (P11).
-- Servern (edge-funktionen game) avgör vem som ser och skriver; spelare läser aldrig tabellerna.
--
-- Realtime används bara som ringklocka: servern skickar en Broadcast utan innehåll till
-- den privata kanalen inbox:<user-id>. Policyn längst ner låter en inloggad bara lyssna
-- på sin egen inbox.

create table public.game_chat_channels (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  -- group: spelare skapade den. gm: GM skapade den. ask_gm: automatisk per spelare.
  -- combat: tillfällig under en strid, undantagen från dubblettregeln.
  kind text not null check (kind in ('group', 'gm', 'ask_gm', 'combat')),
  -- Motorns spelar-id, sorterade och unika. GM är med i alla chattar och står inte här.
  members text[] not null check (cardinality(members) >= 1),
  -- members som text, för dubblettregeln.
  member_key text not null,
  title text check (char_length(title) <= 80),
  -- Motorns combat-id för en combat-chatt som servern öppnade när striden startade (C15).
  combat_id text,
  created_by uuid,
  created_at timestamptz not null default now(),
  -- Satt när en combat-chatt avslutats: läsbar, men ingen kan skriva.
  closed_at timestamptz
);

-- Dubblettregeln (C3): en chatt per exakt grupp, utom combat-chattar (C4).
create unique index game_chat_channels_unique_group
  on public.game_chat_channels (campaign_id, member_key) where kind <> 'combat';
-- En automatisk combat-chatt per strid (C15), så att en ny upplösning inte öppnar den igen.
create unique index game_chat_channels_unique_combat
  on public.game_chat_channels (campaign_id, combat_id) where combat_id is not null;
create index game_chat_channels_campaign on public.game_chat_channels (campaign_id);

create table public.game_chat_messages (
  id bigint generated always as identity primary key,
  channel_id uuid not null references public.game_chat_channels (id) on delete cascade,
  author_user uuid not null,
  -- null = GM skrev.
  author_player text,
  -- Vampyrens namn när meddelandet skrevs.
  author_name text,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index game_chat_messages_channel on public.game_chat_messages (channel_id, id);

-- Läsmarkör per användare och chatt, för olästa-räknaren.
create table public.game_chat_reads (
  channel_id uuid not null references public.game_chat_channels (id) on delete cascade,
  user_id uuid not null,
  last_read bigint not null,
  primary key (channel_id, user_id)
);

alter table public.game_chat_channels enable row level security;
alter table public.game_chat_messages enable row level security;
alter table public.game_chat_reads enable row level security;
revoke all on public.game_chat_channels, public.game_chat_messages, public.game_chat_reads from public, anon, authenticated;
grant all on public.game_chat_channels, public.game_chat_messages, public.game_chat_reads to service_role;

-- Sorterade, unika spelar-id. collate "C" = samma ordning som JavaScripts sort().
create or replace function public.game_chat_normalize(_members text[]) returns text[]
  language sql immutable
  as $$ select coalesce(array_agg(m order by m collate "C"), '{}') from (select distinct unnest(_members) as m) t $$;

create or replace function public.game_chat_json(c public.game_chat_channels, _user uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select jsonb_build_object(
      'id', c.id, 'campaignId', c.campaign_id, 'kind', c.kind, 'members', to_jsonb(c.members),
      'title', c.title, 'combatId', c.combat_id, 'createdAt', public.game_ms(c.created_at), 'closedAt', public.game_ms(c.closed_at),
      'lastMessageAt', (select public.game_ms(max(m.created_at)) from public.game_chat_messages m where m.channel_id = c.id),
      'unread', case when _user is null then 0 else (
        select count(*) from public.game_chat_messages m
        where m.channel_id = c.id and m.author_user <> _user
          and m.id > coalesce((select r.last_read from public.game_chat_reads r where r.channel_id = c.id and r.user_id = _user), 0)
      ) end
    )
  $$;

create or replace function public.game_chat_message_json(m public.game_chat_messages) returns jsonb
  language sql immutable
  as $$
    select jsonb_build_object(
      'id', m.id, 'channelId', m.channel_id, 'authorUser', m.author_user, 'authorPlayer', m.author_player,
      'authorName', m.author_name, 'body', m.body, 'at', public.game_ms(m.created_at))
  $$;

-- Alla chattar i kampanjen med olästa för _user. Servern filtrerar vem som ser vad.
create or replace function public.game_chat_channels_list(_campaign uuid, _user uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select coalesce(jsonb_agg(public.game_chat_json(c, _user) order by c.created_at, c.id), '[]'::jsonb)
    from public.game_chat_channels c where c.campaign_id = _campaign
  $$;

create or replace function public.game_chat_channel_get(_campaign uuid, _channel uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select public.game_chat_json(c, null) from public.game_chat_channels c
    where c.id = _channel and c.campaign_id = _campaign
  $$;

-- {created: true}, eller {created: false, existingId} om gruppen redan har en chatt (C3),
-- eller om striden _combat_id redan har sin chatt (C15).
-- _members: JSON-lista med spelar-id (jsonb som övriga RPC:er, så att PostgREST tar den som den är).
create or replace function public.game_chat_create(
  _id uuid, _campaign uuid, _kind text, _members jsonb, _title text, _created_by uuid, _at_ms bigint, _combat_id text
) returns jsonb
  language plpgsql security definer set search_path = public
  as $$
  declare
    _norm text[] := public.game_chat_normalize(array(select jsonb_array_elements_text(_members)));
    _key text := array_to_string(_norm, ',');
    _new uuid;
    _existing uuid;
  begin
    if _kind = 'combat' then
      -- Combat-chattar skapas alltid (C4), utom en andra gång för samma strid (C15).
      insert into public.game_chat_channels (id, campaign_id, kind, members, member_key, title, combat_id, created_by, created_at)
        values (_id, _campaign, _kind, _norm, _key, _title, _combat_id, _created_by, public.game_ts(_at_ms))
        on conflict (campaign_id, combat_id) where combat_id is not null do nothing
        returning id into _new;
      if _new is not null then return jsonb_build_object('created', true); end if;
      select id into _existing from public.game_chat_channels where campaign_id = _campaign and combat_id = _combat_id;
      return jsonb_build_object('created', false, 'existingId', _existing);
    end if;
    insert into public.game_chat_channels (id, campaign_id, kind, members, member_key, title, created_by, created_at)
      values (_id, _campaign, _kind, _norm, _key, _title, _created_by, public.game_ts(_at_ms))
      on conflict (campaign_id, member_key) where kind <> 'combat' do nothing
      returning id into _new;
    if _new is not null then return jsonb_build_object('created', true); end if;
    select id into _existing from public.game_chat_channels
      where campaign_id = _campaign and member_key = _key and kind <> 'combat';
    return jsonb_build_object('created', false, 'existingId', _existing);
  end;
  $$;

-- "Ask the GM" (C6) för spelare som saknar en chatt med bara sig själva.
create or replace function public.game_chat_ensure_ask_gm(_campaign uuid, _players jsonb, _at_ms bigint) returns void
  language sql security definer set search_path = public
  as $$
    insert into public.game_chat_channels (campaign_id, kind, members, member_key, created_at)
      select _campaign, 'ask_gm', array[p], p, public.game_ts(_at_ms) from jsonb_array_elements_text(_players) as p
      on conflict (campaign_id, member_key) where kind <> 'combat' do nothing
  $$;

-- Äldst först. _after: de första _limit efter id:t. Annars de senaste _limit (före _before).
create or replace function public.game_chat_messages_list(_channel uuid, _after bigint, _before bigint, _limit integer)
  returns jsonb
  language plpgsql stable security definer set search_path = public
  as $$
  begin
    if _after is not null then
      return (select coalesce(jsonb_agg(public.game_chat_message_json(t) order by t.id), '[]'::jsonb) from (
        select * from public.game_chat_messages m where m.channel_id = _channel and m.id > _after
        order by m.id limit _limit) t);
    end if;
    return (select coalesce(jsonb_agg(public.game_chat_message_json(t) order by t.id), '[]'::jsonb) from (
      select * from public.game_chat_messages m where m.channel_id = _channel and (_before is null or m.id < _before)
      order by m.id desc limit _limit) t);
  end;
  $$;

-- null = chatten finns inte eller är avslutad.
create or replace function public.game_chat_post(
  _channel uuid, _author_user uuid, _author_player text, _author_name text, _body text, _at_ms bigint
) returns jsonb
  language plpgsql security definer set search_path = public
  as $$
  declare _row public.game_chat_messages;
  begin
    -- Radlås mot game_chat_close, så att inget skrivs efter att chatten avslutats.
    perform 1 from public.game_chat_channels where id = _channel and closed_at is null for share;
    if not found then return null; end if;
    insert into public.game_chat_messages (channel_id, author_user, author_player, author_name, body, created_at)
      values (_channel, _author_user, _author_player, _author_name, _body, public.game_ts(_at_ms))
      returning * into _row;
    return public.game_chat_message_json(_row);
  end;
  $$;

create or replace function public.game_chat_mark_read(_channel uuid, _user uuid, _message bigint) returns void
  language sql security definer set search_path = public
  as $$
    insert into public.game_chat_reads (channel_id, user_id, last_read) values (_channel, _user, _message)
      on conflict (channel_id, user_id) do update set last_read = greatest(public.game_chat_reads.last_read, excluded.last_read)
  $$;

create or replace function public.game_chat_close(_channel uuid, _at_ms bigint) returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_chat_channels set closed_at = public.game_ts(_at_ms) where id = _channel and closed_at is null;
    return found;
  end;
  $$;

-- Medlemmarna får spelar-id, för att veta vilka konton som ska få en ringning.
create or replace function public.game_campaign_members(_campaign uuid) returns jsonb
  language sql stable security definer set search_path = public, auth
  as $$
    select coalesce(jsonb_agg(jsonb_build_object(
      'userId', m.user_id, 'email', u.email, 'displayName', m.display_name, 'role', m.role, 'playerId', m.player_id
    ) order by m.joined_at, m.user_id), '[]'::jsonb)
    from public.campaign_members m left join auth.users u on u.id = m.user_id
    where m.campaign_id = _campaign
  $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.game_chat_normalize(text[])',
    'public.game_chat_json(public.game_chat_channels, uuid)',
    'public.game_chat_message_json(public.game_chat_messages)',
    'public.game_chat_channels_list(uuid, uuid)',
    'public.game_chat_channel_get(uuid, uuid)',
    'public.game_chat_create(uuid, uuid, text, jsonb, text, uuid, bigint, text)',
    'public.game_chat_ensure_ask_gm(uuid, jsonb, bigint)',
    'public.game_chat_messages_list(uuid, bigint, bigint, integer)',
    'public.game_chat_post(uuid, uuid, text, text, text, bigint)',
    'public.game_chat_mark_read(uuid, uuid, bigint)',
    'public.game_chat_close(uuid, bigint)',
    'public.game_campaign_members(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- Ringklockan (C8): en inloggad får bara lyssna på sin egen privata kanal inbox:<user-id>.
-- Ingen insert-policy: bara servern (service_role) skickar. Kräver att "Allow public access"
-- är avstängt under Realtime → Settings, så att bara privata kanaler finns.
create policy "game inbox: only your own"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = 'inbox:' || (select auth.uid())::text
  );
