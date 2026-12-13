-- Inbjudningslänkar per kampanj (docs/backend/campaign-invites-plan.md, beslut P32–P37).
--
-- En kampanj har högst en giltig länk. GM skapar, byter eller återkallar den i
-- webben; den som öppnar länken inloggad går med i lobbyn som spelare. Inga mejl.
-- Additiv: en ny tabell och nya funktioner (plus borttagning av en kampanj som inte startat).
-- Den gamla tabellen public.invites (per e-post) används inte. Samma säkerhet som förut: RLS utan
-- policyer och RPC bara för service_role (P11). Vem som får skapa kampanjer och
-- vara GM kontrolleras i servern (campaign_members.role), inte med user_roles.

create table public.game_campaign_invites (
  campaign_id uuid primary key references public.campaigns (id) on delete cascade,
  -- 128 slumpbitar (hex) från servern. Unik, så att en länk pekar på en kampanj.
  token text not null unique check (length(token) >= 32),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

alter table public.game_campaign_invites enable row level security;
revoke all on public.game_campaign_invites from public, anon, authenticated;
grant all on public.game_campaign_invites to service_role;

-- Kampanjens länk, eller null.
create or replace function public.game_invite_get(_campaign uuid) returns text
  language sql stable security definer set search_path = public
  as $$ select token from public.game_campaign_invites where campaign_id = _campaign $$;

-- Ny länk (ersätter den gamla), eller _token null = återkalla.
create or replace function public.game_invite_set(_campaign uuid, _token text, _by uuid) returns void
  language plpgsql security definer set search_path = public
  as $$
  begin
    if _token is null then
      delete from public.game_campaign_invites where campaign_id = _campaign;
    else
      insert into public.game_campaign_invites (campaign_id, token, created_by)
        values (_campaign, _token, _by)
        on conflict (campaign_id) do update
          set token = excluded.token, created_by = excluded.created_by, created_at = now();
    end if;
  end;
  $$;

-- Kampanjen bakom en länk: {campaignId, name}, eller null.
create or replace function public.game_invite_lookup(_token text) returns jsonb
  language sql stable security definer set search_path = public
  as $$
    select jsonb_build_object('campaignId', c.id, 'name', c.name)
    from public.game_campaign_invites i join public.campaigns c on c.id = i.campaign_id
    where i.token = _token
  $$;

-- Tar bort en kampanj som inte startat (P37). Allt som hör till den följer med (on delete cascade).
create or replace function public.game_delete_lobby(_campaign uuid) returns boolean
  language plpgsql security definer set search_path = public
  as $$
  begin
    delete from public.campaigns c
      where c.id = _campaign and c.status = 'setup'
        and exists (select 1 from public.game_lobbies l where l.campaign_id = c.id and l.started_at is null);
    return found;
  end;
  $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.game_invite_get(uuid)',
    'public.game_invite_set(uuid, text, uuid)',
    'public.game_invite_lookup(text)',
    'public.game_delete_lobby(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;
