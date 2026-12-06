/**
 * Lobbyn på startsidan (P21–P26): spelaren ser titeln GM gett hen och väljer
 * vilken av sina vampyrer som ska spela kampanjen, eller bygger en ny med titeln.
 * GM ser alla spelares titlar och val; GM ger titlar och startar med GM-verktyget.
 * Ingen design; bara flödet.
 */
import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CONTENT, type CharacterBuild, type Content, type TitleAssignment } from '@vampyre/engine';
import type { CampaignSummary, GmLobbyResponse, LobbyResponse } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { CharacterBuilder, newBuild } from './CharacterBuilder';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export function titleLabel(a: TitleAssignment, content: Content = DEFAULT_CONTENT): string {
  const title = content.titles[a.title].name;
  return a.disguise ? `${title} (disguised as ${content.titles[a.disguise].name})` : title;
}

function vampireLabel(build: CharacterBuild, content: Content): string {
  return `${build.name}, ${content.clans[build.clan].name}`;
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
  const [building, setBuilding] = useState(false);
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
          initial={newBuild(content, a.title, a.disguise)}
          content={content}
          lockTitle
          onCancel={() => setBuilding(false)}
          onSave={async (build) => {
            try {
              const res = await api.call({ op: 'character_save', build });
              if (!res.ok) return res.issues;
              onCharactersChanged();
              setBuilding(false);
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
          ? 'The campaign has started. Reload the page to open it.'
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
            <p>None of your vampires is a {titleLabel(lobby.assignment, content)}.</p>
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
          <button type="button" disabled={busy} onClick={() => setBuilding(true)}>
            + Build a new {content.titles[lobby.assignment.title].name}
          </button>
        </>
      )}
      {campaign.role === 'gm' && <GmLobby api={api} campaignId={campaignId} refreshKey={refreshKey} onSetup={onSetup} />}
    </div>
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
