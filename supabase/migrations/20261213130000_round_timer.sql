-- Rondens klocka (docs/backend/round-timer-plan.md, beslut RT1–RT8 i docs/decisions/round-timer.md).
--
-- Ronden löses automatiskt när deadline passerat eller alla spelare låst sina
-- listor, om kampanjen har automatisk upplösning påslagen. Själva upplösningen
-- görs av edge-funktionen `game` (operationen `round_tick`), som pg_cron anropar
-- varje minut (supabase/cron/round_tick.sql, körs separat). Här finns bara
-- inställningarna och frågorna som `round_tick` och startsidan behöver.
-- Additiv: två kolumner och nya funktioner. Bara service_role kör dem (P11).

-- Befintliga kampanjer får av (false), så att inget ändras för en kampanj som redan
-- spelas; nya kampanjer får automatisk upplösning (RT2).
alter table public.game_states add column if not exists auto_resolve boolean not null default false;
alter table public.game_states alter column auto_resolve set default true;
alter table public.game_states add column if not exists round_hours integer not null default 72;
alter table public.game_states drop constraint if exists game_states_round_hours_check;
alter table public.game_states add constraint game_states_round_hours_check check (round_hours between 1 and 1440);

-- Inställningarna, eller null om kampanjen inte har något spel.
create or replace function public.game_round_settings(_campaign uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select jsonb_build_object('autoResolve', s.auto_resolve, 'roundHours', s.round_hours)
    from public.game_states s where s.campaign_id = _campaign
  $$;

create or replace function public.game_round_settings_save(_campaign uuid, _auto_resolve boolean, _round_hours integer)
  returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    update public.game_states set auto_resolve = _auto_resolve, round_hours = _round_hours
      where campaign_id = _campaign;
    return found;
  end;
  $$;

-- Kampanjer med automatisk upplösning vars aktuella rond är redo: öppen, i
-- inlämningsfasen, och antingen passerad deadline eller alla kopplade spelare har
-- låst (RT3). Servern kontrollerar igen med motorn innan den stänger.
create or replace function public.game_due_rounds(_now_ms bigint) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select coalesce(jsonb_agg(r.campaign_id order by r.deadline, r.campaign_id), '[]'::jsonb)
    from public.game_rounds r
    join public.game_states s on s.campaign_id = r.campaign_id
    where s.auto_resolve
      and r.status = 'open'
      and s.state ->> 'phase' = 'submission'
      and r.round = (s.state ->> 'round')::int
      and (
        r.deadline <= public.game_ts(_now_ms)
        or (
          exists (select 1 from public.campaign_members m
                  where m.campaign_id = r.campaign_id and m.player_id is not null)
          and not exists (
            select 1 from public.campaign_members m
            where m.campaign_id = r.campaign_id and m.player_id is not null
              and not exists (
                select 1 from public.game_submissions x
                where x.campaign_id = r.campaign_id and x.round = r.round
                  and x.player_id = m.player_id and x.locked))
        )
      )
  $$;

-- Startsidan (S-f, S-g): aktuell rond per startad kampanj där användaren är med,
-- och om användarens egen lista är inlämnad. Inget om andra spelare.
create or replace function public.game_user_rounds(_user uuid) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select coalesce(jsonb_object_agg(m.campaign_id::text, jsonb_build_object(
      'round', (s.state ->> 'round')::int,
      'maxRounds', (s.state ->> 'maxRounds')::int,
      'phase', s.state ->> 'phase',
      'status', r.status,
      'deadline', public.game_ms(r.deadline),
      'autoResolve', s.auto_resolve,
      'submitted', x.player_id is not null,
      'locked', coalesce(x.locked, false)
    )), '{}'::jsonb)
    from public.campaign_members m
    join public.game_states s on s.campaign_id = m.campaign_id
    join lateral (
      select * from public.game_rounds g where g.campaign_id = m.campaign_id order by g.round desc limit 1
    ) r on true
    left join public.game_submissions x
      on x.campaign_id = m.campaign_id and x.round = r.round and x.player_id = m.player_id
    where m.user_id = _user
  $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.game_round_settings(uuid)',
    'public.game_round_settings_save(uuid, boolean, integer)',
    'public.game_due_rounds(bigint)',
    'public.game_user_rounds(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
