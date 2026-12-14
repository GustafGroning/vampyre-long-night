/**
 * Lobbyn på startsidan (P21–P26): spelaren ser titeln GM gett hen och väljer
 * vilken av sina vampyrer som ska spela kampanjen, eller bygger en ny med titeln.
 * GM ser alla spelares titlar och val; GM ger titlar och startar med GM-verktyget.
 * Ingen design; bara flödet.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_CONTENT,
  type CharacterBuild,
  type CharacterSheet,
  type Content,
  type TitleAssignment,
} from '@vampyre/engine';
import type { CampaignSummary, GmLobbyResponse, LobbyResponse } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { CharacterBuilder, newBuild, rebuildWithTitle } from './CharacterBuilder';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export function titleLabel(a: TitleAssignment, content: Content = DEFAULT_CONTENT): string {
  const title = content.titles[a.title].name;
  return a.disguise ? `${title} (disguised as ${content.titles[a.disguise].name})` : title;
}

function vampireLabel(build: CharacterBuild, content: Content): string {
  return `${build.name}, ${content.clans[build.clan].name}`;
}

/** Vampyrens egen titel, som i "My vampires". */
function buildTitleLabel(build: CharacterBuild, content: Content): string {
  return titleLabel({ title: build.title, disguise: build.disguise }, content);
}

export function CampaignLobby({
  api,
  campaign,
  refreshKey,
  onCharactersChanged,
  onSetup,
}: {
  api: ApiClient;
  campaign: CampaignSummary;
  /** Ändras när kontots vampyrer ändrats någon annanstans på sidan. */
  refreshKey: number;
  onCharactersChanged: () => void;
  /** GM öppnar kampanjens uppsättning (P27). */
  onSetup?: () => void;
}) {
  const content = DEFAULT_CONTENT;
  const [lobby, setLobby] = useState<LobbyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Bygget som visas i byggaren (nytt eller baserat på en annan vampyr), annars null. */
  const [building, setBuilding] = useState<CharacterBuild | null>(null);
  /** Kontots alla vampyrer, för att visa dem som har en annan titel. */
  const [characters, setCharacters] = useState<readonly CharacterSheet[]>([]);
  const campaignId = campaign.campaignId;

  useEffect(() => {
    api
      .call({ op: 'lobby', campaignId })
      .then((l) => {
        setLobby(l);
        setError(null);
      })
      .catch((e: unknown) => setError(message(e)));
  }, [api, campaignId, refreshKey]);

  useEffect(() => {
    if (campaign.role !== 'player') return;
    api
      .call({ op: 'characters' })
      .then((r) => setCharacters(r.characters))
      // Listan är bara en hjälp; lobbyn fungerar utan den.
      .catch(() => setCharacters([]));
  }, [api, campaign.role, refreshKey]);

  const run = async (op: () => Promise<LobbyResponse>) => {
    setBusy(true);
    try {
      setLobby(await op());
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = (characterId: string) => run(() => api.call({ op: 'lobby_choose', campaignId, characterId }));

  if (building && lobby?.assignment) {
    const a = lobby.assignment;
    return (
      <section aria-label={`New vampire for ${campaign.name}`}>
        <h3>New {titleLabel(a, content)} for {campaign.name}</h3>
        <CharacterBuilder
          initial={building}
          content={content}
          lockTitle
          onCancel={() => setBuilding(null)}
          onSave={async (build) => {
            try {
              const res = await api.call({ op: 'character_save', build });
              if (!res.ok) return res.issues;
              onCharactersChanged();
              setBuilding(null);
              await choose(res.characterId);
              return null;
            } catch (e) {
              return message(e);
            }
          }}
        />
      </section>
    );
  }

  return (
    <div className="campaign-lobby" aria-label={`Lobby for ${campaign.name}`}>
      <p>
        {lobby?.started
          ? 'The campaign has started. It can be opened here within half a minute.'
          : 'The campaign has not started yet.'}
      </p>
      {error && <p role="alert">{error}</p>}
      {!lobby && !error && <p>Loading…</p>}
      {lobby && !lobby.assignment && campaign.role === 'player' && (
        <p>The GM has not given you a title yet.</p>
      )}
      {lobby?.assignment && (
        <>
          <p>
            Your title: <strong>{titleLabel(lobby.assignment, content)}</strong>
          </p>
          {lobby.choice ? (
            <p>
              You play <strong>{vampireLabel(lobby.choice.build, content)}</strong>.{' '}
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => api.call({ op: 'lobby_leave', campaignId }))}
              >
                Withdraw
              </button>
            </p>
          ) : (
            <p>Choose which of your vampires plays this campaign.</p>
          )}
          {lobby.eligible.length === 0 ? (
            <p>
              None of your vampires is a {titleLabel(lobby.assignment, content)}. In a campaign you can only play a
              vampire with the title the GM gave you. Build a new one, or base one on a vampire you already have.
            </p>
          ) : (
            <ul className="lobby-choices">
              {lobby.eligible.map((c) => {
                const chosen = lobby.choice?.characterId === c.id;
                return (
                  <li key={c.id}>
                    {vampireLabel(c.build, content)}{' '}
                    {chosen ? (
                      <em>chosen</em>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void choose(c.id)}
                        aria-label={`Play ${c.build.name} in ${campaign.name}`}
                      >
                        Play this vampire
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => setBuilding(newBuild(content, lobby.assignment!.title, lobby.assignment!.disguise))}
          >
            + Build a new {content.titles[lobby.assignment.title].name}
          </button>
          <OtherTitles
            assignment={lobby.assignment}
            others={characters.filter((c) => !lobby.eligible.some((e) => e.id === c.id))}
            busy={busy}
            content={content}
            onBase={(c) =>
              setBuilding(rebuildWithTitle(c.build, lobby.assignment!.title, lobby.assignment!.disguise, content))
            }
          />
        </>
      )}
      {campaign.role === 'gm' && <GmLobby api={api} campaignId={campaignId} refreshKey={refreshKey} onSetup={onSetup} />}
    </div>
  );
}

/**
 * Spelarens vampyrer med en annan titel än den GM gav. De kan inte spela kampanjen
 * (K12), men spelaren kan bygga en ny vampyr med rätt titel baserad på en av dem.
 */
function OtherTitles({
  assignment,
  others,
  busy,
  content,
  onBase,
}: {
  assignment: TitleAssignment;
  others: readonly CharacterSheet[];
  busy: boolean;
  content: Content;
  onBase: (c: CharacterSheet) => void;
}) {
  if (others.length === 0) return null;
  const title = content.titles[assignment.title].name;
  return (
    <section aria-label="Vampires with another title">
      <p>
        Your other vampires have another title and cannot play this campaign. You can base a new {title} on one of
        them: name, concept and clan are copied, and you choose the rest for the new title. The original is kept.
      </p>
      <ul className="lobby-other-titles">
        {others.map((c) => (
          <li key={c.id}>
            {vampireLabel(c.build, content)} ({buildTitleLabel(c.build, content)}){' '}
            <button
              type="button"
              disabled={busy}
              onClick={() => onBase(c)}
              aria-label={`Build a new ${title} based on ${c.build.name}`}
            >
              Base a new {title} on this vampire
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** GM:s överblick. Titlar, karta, placering och start görs i uppsättningen (P27). */
function GmLobby({
  api,
  campaignId,
  refreshKey,
  onSetup,
}: {
  api: ApiClient;
  campaignId: string;
  refreshKey: number;
  onSetup?: (() => void) | undefined;
}) {
  const content = DEFAULT_CONTENT;
  const [lobby, setLobby] = useState<GmLobbyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api
      .call({ op: 'gm_lobby', campaignId })
      .then(setLobby)
      .catch((e: unknown) => setError(message(e)));
  }, [api, campaignId]);
  useEffect(load, [load, refreshKey]);

  if (error) return <p role="alert">{error}</p>;
  if (!lobby) return null;
  const players = lobby.rows.filter((r) => r.assignment);
  return (
    <section aria-label="Players in the lobby">
      <h3>Players (GM)</h3>
      {players.length === 0 ? (
        <p>No player has a title yet.</p>
      ) : (
        <ul>
          {players.map((r) => (
            <li key={r.userId}>
              {r.displayName ?? r.email ?? r.userId}: {titleLabel(r.assignment!, content)},{' '}
              {r.choice ? vampireLabel(r.choice.build, content) : 'no vampire chosen yet'}
            </li>
          ))}
        </ul>
      )}
      <p>
        {onSetup && (
          <button type="button" onClick={onSetup}>
            Set up campaign
          </button>
        )}{' '}
        <button type="button" onClick={load}>
          Refresh
        </button>
      </p>
    </section>
  );
}
