/**
 * GM:s uppsättning av en kampanj i lobbyn (Trello "GM kampanj set up", P27–P29):
 * spelare och titlar (sätta eller slumpa), kartan, startstäder, startartefakter
 * och start. Titlar sparas direkt på servern; resten är ett utkast som sparas med
 * "Save setup". Slumpningen körs med motorns funktioner och en ny seed, så att
 * GM ser resultatet och kan ändra det. Ingen design; bara flödet.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ARTIFACT_KEYS,
  DEFAULT_CONTENT,
  V1_CREATABLE_TITLES,
  createLobby,
  defaultTitleCounts,
  deriveCharacter,
  randomizeArtifacts,
  randomizeCityFeatures,
  randomizePlacements,
  requiresBoundDiscipline,
  type ArtifactKey,
  type CampaignLobby,
  type CampaignSetupConfig,
  type DisguiseTitle,
  type MapTemplate,
  type Faction,
  type Title,
} from '@vampyre/engine';
import type { GmLobbyResponse, GmLobbyRow, GmMapSource } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { titleLabel } from '../characters/CampaignLobby';
import { InviteSection } from './InviteSection';
import { MapEditor } from './MapEditor';
import {
  BASE_MAPS,
  freshSeed,
  mapFileContent,
  mapFileName,
  newSetup,
  parseMapFile,
  record,
  redo,
  replaceMap,
  setArtifacts,
  setPlacement,
  startHistory,
  undo,
  type BaseMapKey,
  type History,
} from './setupModel';

const content = DEFAULT_CONTENT;
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const who = (r: GmLobbyRow) => r.displayName ?? r.email ?? r.userId;

/** Titlar och förklädnader GM kan välja per spelare. */
type TitleChoice = { value: string; title: Title; disguise: DisguiseTitle | null };
const TITLE_CHOICES: TitleChoice[] = V1_CREATABLE_TITLES.flatMap((t): TitleChoice[] =>
  t === 'archbishop'
    ? (['prince', 'baron'] as const).map((d) => ({ value: `archbishop:${d}`, title: t, disguise: d }))
    : [{ value: t, title: t, disguise: null }],
);

/** Lobbyn som motorn ser den, byggd ur GM:s rader (för slumpning och förväntat antal artefakter). */
function lobbyFromRows(campaignId: string, rows: GmLobbyRow[]): CampaignLobby {
  const base = createLobby(campaignId);
  return {
    ...base,
    assignments: Object.fromEntries(rows.flatMap((r) => (r.assignment ? [[r.userId, r.assignment]] : []))),
    seats: rows.flatMap((r) => (r.choice ? [{ userId: r.userId, characterId: r.choice.characterId as never, characterVersion: 0, build: r.choice.build }] : [])),
  };
}

export function GmCampaignSetup({
  api,
  campaignId,
  name,
  onClose,
}: {
  api: ApiClient;
  campaignId: string;
  name: string;
  onClose: () => void;
}) {
  const [lobby, setLobby] = useState<GmLobbyResponse | null>(null);
  // Utkastet med historik för Undo/Redo (P30).
  const [history, setHistory] = useState<History<CampaignSetupConfig> | null>(null);
  const draft = history?.present ?? null;
  const [mapSources, setMapSources] = useState<GmMapSource[]>([]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);

  const apply = useCallback((l: GmLobbyResponse, keepDraft: boolean) => {
    setLobby(l);
    if (!keepDraft) {
      setHistory(startHistory(l.setup ?? newSetup('british_isles')));
      setDirty(l.setup === null);
    }
  }, []);

  useEffect(() => {
    api
      .call({ op: 'gm_lobby', campaignId })
      .then((l) => apply(l, false))
      .catch((e: unknown) => setError(message(e)));
    // Kartor från GM:s andra kampanjer (P31); fel här stoppar inte uppsättningen.
    api
      .call({ op: 'gm_map_sources', campaignId })
      .then((r) => setMapSources(r.maps))
      .catch(() => setMapSources([]));
  }, [api, campaignId, apply]);

  /** Serveranrop som ger en ny lobby; utkastet ligger kvar om det inte är det som sparas. */
  const run = async (op: () => Promise<GmLobbyResponse>, keepDraft = true, done?: string) => {
    setBusy(true);
    try {
      apply(await op(), keepDraft);
      setError(null);
      setNotice(done ?? null);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const change = (next: CampaignSetupConfig, merge?: string) => {
    setHistory((h) => (h ? record(h, next, merge) : startHistory(next)));
    setDirty(true);
    setNotice(null);
  };
  const step = (dir: 'undo' | 'redo') => {
    setHistory((h) => (h ? (dir === 'undo' ? undo(h) : redo(h)) : h));
    setDirty(true);
    setNotice(null);
  };
  const canUndo = (history?.past.length ?? 0) > 0;
  const canRedo = (history?.future.length ?? 0) > 0;

  // Ctrl/Cmd+Z och Ctrl/Cmd+Shift+Z (Ctrl+Y) utanför textfält, som i andra redigerare.
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) stepRef.current('undo');
      else if ((k === 'z' && e.shiftKey) || k === 'y') stepRef.current('redo');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const engineLobby = useMemo(() => (lobby ? lobbyFromRows(campaignId, lobby.rows) : null), [lobby, campaignId]);

  if (error && !lobby) return <p role="alert">{error}</p>;
  if (!lobby || !draft || !engineLobby) return <p>Loading…</p>;

  const seated = lobby.rows.filter((r) => r.choice);
  const homeOf = (cityKey: string): { name: string; sect: Faction } | null => {
    for (const r of seated) {
      if (draft.placements[r.userId] !== cityKey || !r.choice) continue;
      const d = deriveCharacter(r.choice.build, content);
      if (d.ok && d.value.startsWithCity) return { name: d.value.name, sect: d.value.disguise?.faction ?? d.value.faction };
    }
    return null;
  };

  // Historiken ligger kvar efter sparning, så att GM kan ångra även det som sparats.
  const save = async () => {
    if (await run(() => api.call({ op: 'gm_setup_save', campaignId, setup: draft }), true, 'Setup saved.')) setDirty(false);
  };

  if (started) {
    return (
      <main className="gm-setup">
        <h2>{name}</h2>
        <p role="status">The campaign has started. The players can open it from their start page.</p>
        <button type="button" onClick={onClose}>
          Back
        </button>
      </main>
    );
  }

  return (
    <main className="gm-setup" aria-label={`Set up ${name}`}>
      <header className="gm-setup-header">
        <h2>Set up {name}</h2>
        <button type="button" onClick={onClose}>
          Back
        </button>
        <button type="button" disabled={busy || !dirty} onClick={() => void save()}>
          Save setup
        </button>
        <button type="button" disabled={!canUndo} onClick={() => step('undo')} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button type="button" disabled={!canRedo} onClick={() => step('redo')} title="Redo (Ctrl+Shift+Z)">
          Redo
        </button>
        {dirty ? <span className="hint">Unsaved changes</span> : <span className="hint">All changes saved</span>}
      </header>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      <PlayersSection api={api} campaignId={campaignId} lobby={lobby} busy={busy} run={run} />
      <InviteSection api={api} campaignId={campaignId} name={name} lobby={lobby} busy={busy} run={run} onDeleted={onClose} />

      <section aria-label="Map">
        <h3>Map</h3>
        <BaseMapPicker
          sources={mapSources}
          onPick={(map) => change(replaceMap(draft, map))}
          onError={setError}
          current={draft.map}
        />{' '}
        <button type="button" onClick={() => change({ ...draft, map: randomizeCityFeatures(draft.map, freshSeed()) })}>
          Randomize problems and specials
        </button>
        <p className="hint">
          Undo and Redo cover the map, starting cities and artifacts until you leave this page. Titles and players are saved at once.
        </p>
        <MapEditor setup={draft} onChange={change} homeOf={homeOf} />
      </section>

      <StartSection lobby={lobby} engineLobby={engineLobby} draft={draft} onChange={change} />

      <section aria-label="Start the campaign">
        <h3>Start</h3>
        <StartControls
          lobby={lobby}
          dirty={dirty}
          busy={busy}
          onStart={async (deadlineHours) => {
            setBusy(true);
            try {
              await api.call({ op: 'gm_start_campaign', campaignId, deadlineHours });
              setStarted(true);
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </section>
    </main>
  );
}

type MapChoice = `base:${BaseMapKey}` | `campaign:${string}`;

/**
 * Var kartan kommer ifrån: en inbyggd karta, en annan kampanj där GM är GM, eller
 * en kartfil (P31). Att byta karta rensar startstäderna; det går att ångra.
 */
function BaseMapPicker({
  sources,
  current,
  onPick,
  onError,
}: {
  sources: GmMapSource[];
  current: MapTemplate;
  onPick: (map: MapTemplate) => void;
  onError: (message: string | null) => void;
}) {
  const [choice, setChoice] = useState<MapChoice>('base:british_isles');
  const file = useRef<HTMLInputElement>(null);
  const pickMap = (map: MapTemplate) => {
    if (current.cities.length === 0 || window.confirm('Replace the current map? Starting cities on it are cleared.')) {
      onPick(map);
      onError(null);
    }
  };
  const use = () => {
    if (choice.startsWith('base:')) {
      pickMap(newSetup(choice.slice(5) as BaseMapKey).map);
      return;
    }
    const src = sources.find((m) => `campaign:${m.campaignId}` === choice);
    if (src) pickMap(src.map);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([mapFileContent(current)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = mapFileName(current);
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <span className="map-picker">
      <label>
        Start from{' '}
        <select value={choice} onChange={(e) => setChoice(e.target.value as MapChoice)}>
          <optgroup label="Built-in maps">
            {(Object.keys(BASE_MAPS) as BaseMapKey[]).map((k) => (
              <option key={k} value={`base:${k}`}>
                {BASE_MAPS[k].label}
              </option>
            ))}
          </optgroup>
          {sources.length > 0 && (
            <optgroup label="From your other campaigns">
              {sources.map((m) => (
                <option key={m.campaignId} value={`campaign:${m.campaignId}`}>
                  {`${m.campaignName}: ${m.map.name} (${m.map.cities.length} cities)`}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>{' '}
      <button type="button" onClick={use}>
        Use this map
      </button>{' '}
      <button type="button" onClick={download}>
        Download map
      </button>{' '}
      <button type="button" onClick={() => file.current?.click()}>
        Load map from file
      </button>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        aria-label="Map file"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          // FileReader i stället för File.text(): fungerar överallt, även i jsdom.
          const reader = new FileReader();
          reader.onload = () => {
            const res = parseMapFile(typeof reader.result === 'string' ? reader.result : '');
            if (res.ok) pickMap(res.map);
            else onError(res.error);
          };
          reader.onerror = () => onError('Could not read the file.');
          reader.readAsText(f);
        }}
      />
    </span>
  );
}

function PlayersSection({
  api,
  campaignId,
  lobby,
  busy,
  run,
}: {
  api: ApiClient;
  campaignId: string;
  lobby: GmLobbyResponse;
  busy: boolean;
  run: (op: () => Promise<GmLobbyResponse>, keepDraft?: boolean, done?: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState('');
  const players = lobby.rows.filter((r) => r.role === 'player' || r.assignment);
  const [counts, setCounts] = useState<Partial<Record<Title, number>> | null>(null);
  const shown = counts ?? defaultTitleCounts(players.length);
  const total = V1_CREATABLE_TITLES.reduce((n, t) => n + (shown[t] ?? 0), 0);

  const assign = (r: GmLobbyRow, value: string) => {
    if (!r.email) return;
    const choice = TITLE_CHOICES.find((c) => c.value === value);
    void run(async () => {
      await api.call({
        op: 'gm_assign_title',
        campaignId,
        email: r.email!,
        title: choice ? choice.title : null,
        ...(choice?.disguise ? { disguise: choice.disguise } : {}),
      });
      return api.call({ op: 'gm_lobby', campaignId });
    });
  };

  return (
    <section aria-label="Players and titles">
      <h3>Players and titles</h3>
      <table className="setup-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Title</th>
            <th>Vampire</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {players.map((r) => (
            <tr key={r.userId}>
              <td>{who(r)}</td>
              <td>
                <select
                  aria-label={`Title for ${who(r)}`}
                  disabled={busy || !r.email}
                  value={r.assignment ? (r.assignment.disguise ? `archbishop:${r.assignment.disguise}` : r.assignment.title) : ''}
                  onChange={(e) => assign(r, e.target.value)}
                >
                  <option value="">No title</option>
                  {TITLE_CHOICES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {titleLabel({ title: c.title, disguise: c.disguise }, content)}
                    </option>
                  ))}
                </select>
              </td>
              <td>{r.choice ? `${r.choice.build.name}, ${content.clans[r.choice.build.clan].name}` : 'not chosen yet'}</td>
              <td>
                {r.role === 'gm' ? (
                  'GM'
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Make ${who(r)} a GM`}
                      onClick={() => void run(async () => {
                        await api.call({ op: 'gm_set_role', campaignId, userId: r.userId, role: 'gm' });
                        return api.call({ op: 'gm_lobby', campaignId });
                      })}
                    >
                      Make GM
                    </button>{' '}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${who(r)} from the campaign`}
                      onClick={() => void run(async () => {
                        await api.call({ op: 'gm_kick', campaignId, userId: r.userId });
                        return api.call({ op: 'gm_lobby', campaignId });
                      })}
                    >
                      Remove
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => api.call({ op: 'gm_add_player', campaignId, email: email.trim() })).then((ok) => ok && setEmail(''));
        }}
      >
        <label>
          Add player by email <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>{' '}
        <button type="submit" disabled={busy || !email.trim()}>
          Add player
        </button>
      </form>
      <fieldset className="title-counts">
        <legend>Randomize titles</legend>
        {V1_CREATABLE_TITLES.map((t) => (
          <label key={t}>
            {content.titles[t].name}{' '}
            <input
              type="number"
              min={0}
              value={shown[t] ?? 0}
              onChange={(e) => setCounts({ ...shown, [t]: Math.max(0, Number(e.target.value) || 0) })}
            />
          </label>
        ))}
        <p className="hint">
          {total} titles for {players.length} players. Archbishops get a random disguise. Players whose title changes must choose a vampire
          again.
        </p>
        <button
          type="button"
          disabled={busy || total !== players.length || players.length === 0}
          onClick={() => void run(() => api.call({ op: 'gm_randomize_titles', campaignId, counts: shown }), true, 'Titles randomized.')}
        >
          Randomize titles
        </button>
      </fieldset>
    </section>
  );
}

function StartSection({
  lobby,
  engineLobby,
  draft,
  onChange,
}: {
  lobby: GmLobbyResponse;
  engineLobby: CampaignLobby;
  draft: CampaignSetupConfig;
  onChange: (next: CampaignSetupConfig) => void;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const seated = lobby.rows.filter((r) => r.choice);
  const artifactChoices = ARTIFACT_KEYS.filter((k) => !requiresBoundDiscipline(k));
  const randomize = (what: 'placements' | 'artifacts') => {
    const seed = freshSeed();
    const res = what === 'placements' ? randomizePlacements(engineLobby, draft.map, seed, content) : randomizeArtifacts(engineLobby, seed, content);
    if (!res.ok) {
      setProblem(res.issues.map((i) => i.message).join('. '));
      return;
    }
    setProblem(null);
    onChange(what === 'placements' ? { ...draft, placements: res.value as Record<string, string> } : { ...draft, artifacts: res.value as Record<string, ArtifactKey[]> });
  };
  const expected = (row: GmLobbyRow) => {
    const d = row.choice ? deriveCharacter(row.choice.build, content) : null;
    return d?.ok ? d.value.randomArtifacts : 0;
  };

  return (
    <section aria-label="Starting cities and artifacts">
      <h3>Starting cities and artifacts</h3>
      {seated.length === 0 ? (
        <p>No player has chosen a vampire yet. Starting cities and artifacts are set per vampire.</p>
      ) : (
        <>
          <button type="button" onClick={() => randomize('placements')}>
            Randomize starting cities
          </button>{' '}
          <button type="button" onClick={() => randomize('artifacts')}>
            Randomize artifacts
          </button>
          {problem && <p role="alert">{problem}</p>}
          <table className="setup-table">
            <thead>
              <tr>
                <th>Vampire</th>
                <th>Starting city</th>
                <th>Artifacts</th>
              </tr>
            </thead>
            <tbody>
              {seated.map((r) => {
                const vampire = r.choice!.build.name;
                const own = draft.artifacts[r.userId];
                const n = expected(r);
                return (
                  <tr key={r.userId}>
                    <td>
                      {vampire} ({titleLabel(r.assignment ?? { title: r.choice!.build.title, disguise: r.choice!.build.disguise }, content)})
                    </td>
                    <td>
                      <select
                        aria-label={`Starting city for ${vampire}`}
                        value={draft.placements[r.userId] ?? ''}
                        onChange={(e) => onChange(setPlacement(draft, r.userId, e.target.value || null))}
                      >
                        <option value="">Not placed</option>
                        {draft.map.cities.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      {r.choice!.build.title === 'inner_circle' && draft.placements[r.userId] && (
                        <span className="hint"> Gets an Inner Circle Stronghold.</span>
                      )}
                    </td>
                    <td>
                      {own === undefined ? (
                        <span>
                          {n === 0 ? 'None' : `${n} random at start`}{' '}
                          <button type="button" onClick={() => onChange(setArtifacts(draft, r.userId, []))}>
                            Choose
                          </button>
                        </span>
                      ) : (
                        <span className="artifact-picks">
                          {own.map((k) => (
                            <span key={k} className="artifact-pick">
                              {content.artifacts[k].name}{' '}
                              <button
                                type="button"
                                aria-label={`Remove ${content.artifacts[k].name} from ${vampire}`}
                                onClick={() => onChange(setArtifacts(draft, r.userId, own.filter((x) => x !== k)))}
                              >
                                ✕
                              </button>
                            </span>
                          ))}
                          <select
                            aria-label={`Give an artifact to ${vampire}`}
                            value=""
                            onChange={(e) => e.target.value && onChange(setArtifacts(draft, r.userId, [...own, e.target.value as ArtifactKey]))}
                          >
                            <option value="">Add artifact…</option>
                            {artifactChoices
                              .filter((k) => !Object.values(draft.artifacts).some((list) => list.includes(k)))
                              .map((k) => (
                                <option key={k} value={k}>
                                  {content.artifacts[k].name}
                                </option>
                              ))}
                          </select>
                          {own.length !== n && <span className="hint"> The title gives {n}.</span>}{' '}
                          <button type="button" onClick={() => onChange(setArtifacts(draft, r.userId, null))}>
                            Random instead
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function StartControls({
  lobby,
  dirty,
  busy,
  onStart,
}: {
  lobby: GmLobbyResponse;
  dirty: boolean;
  busy: boolean;
  onStart: (deadlineHours: number) => void;
}) {
  const [hours, setHours] = useState(72);
  const issues = lobby.setupIssues ?? ['Save the setup first'];
  return (
    <div>
      {dirty && <p>Save the setup before you start.</p>}
      {issues.length > 0 ? (
        <ul className="setup-issues" aria-label="What stops the start">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      ) : (
        !dirty && <p>Everything is ready.</p>
      )}
      <label>
        Deadline for round 1 (hours){' '}
        <input type="number" min={1} value={hours} onChange={(e) => setHours(Math.max(1, Number(e.target.value) || 1))} />
      </label>{' '}
      <button
        type="button"
        disabled={busy || dirty || issues.length > 0}
        onClick={() => {
          if (window.confirm('Start the campaign? The setup cannot be changed afterwards.')) onStart(hours);
        }}
      >
        Start campaign
      </button>
    </div>
  );
}
