/**
 * GM:s genomgång av en rond (G5): varje rad i varje spelares lista, vad den
 * resulterade i och alla events som hör till den. Byggs bara ur listorna och
 * eventen, så samma funktion används för förhandsvisningen och för gamla ronder.
 * Bara för GM: innehåller sann identitet och allt som är dolt för spelare.
 */
import { ACTION_CATALOG } from '../catalog/registry.js';
import type { Content } from '../content/index.js';
import type { ArtifactId, CityId, MinionId, PlayerId } from '../state/ids.js';
import { sortedIds } from '../state/json.js';
import { artifactsHeldBy, minionsOwnedBy, playerVp } from '../state/queries.js';
import type { GameState } from '../state/types.js';
import type { Json, PhaseId, RoundEvent, Submission } from '../round/types.js';

export type RundownStatus = 'resolved' | 'failed' | 'rejected' | 'awaiting' | 'not_reached';

export interface RundownEvent {
  seq: number;
  phase: PhaseId;
  kind: string;
  /** Läsbar rad, t.ex. "Moved: from London to Bristol". */
  text: string;
  /** Vilka som ser eventet: "Everyone", "GM only" eller spelarnas namn. */
  audience: string;
}

export interface RundownEntry {
  entryId: string;
  /** Slot = position i listan, från 1. */
  slot: number;
  actionId: string;
  actionName: string;
  /** "Vampire" eller minionens namn. */
  performer: string;
  /** Valen, med id översatta till namn. */
  params: { key: string; value: string }[];
  status: RundownStatus;
  reason: string | null;
  /** Blood som betalades tillbaka (misslyckad action). */
  refund: number;
  /** GM har strukit raden (G3). */
  struck: boolean;
  events: RundownEvent[];
}

export interface RundownPlayer {
  playerId: string;
  name: string;
  submitted: boolean;
  locked: boolean;
  royalPrivilegesToSpend: number;
  votes: Record<string, number>;
  entries: RundownEntry[];
  /** Spelarens events som inte hör till en rad (betalning, upkeep, inkomst …). */
  events: RundownEvent[];
}

export interface RoundRundown {
  round: number;
  players: RundownPlayer[];
  /** Events utan spelare och utan rad (debatt, slotordning, stadsinkomst …). */
  general: RundownEvent[];
}

const humanize = (s: string) => {
  const t = s.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Översätter ett id i state (spelare, stad, minion, artefakt, action) till ett namn. */
export function nameOf(state: GameState, content: Content, value: string): string {
  const p = state.players[value as PlayerId];
  if (p) return p.name;
  const c = state.cities[value as CityId];
  if (c) return c.name;
  const m = state.minions[value as MinionId];
  if (m) return m.name;
  const a = state.artifacts[value as ArtifactId];
  if (a) return content.artifacts[a.definition]?.name ?? value;
  const sea = state.seaRegions[value as keyof GameState['seaRegions']];
  if (sea) return sea.name;
  const action = ACTION_CATALOG[value];
  if (action) return action.name;
  return value;
}

function valueText(state: GameState, content: Content, v: Json | undefined): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return nameOf(state, content, v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map((x) => valueText(state, content, x)).join(', ');
  return Object.entries(v)
    .map(([k, x]) => `${humanize(k).toLowerCase()} ${valueText(state, content, x)}`)
    .join(', ');
}

function audienceText(state: GameState, e: RoundEvent): string {
  switch (e.audience.kind) {
    case 'public':
      return 'Everyone';
    case 'gm':
      return 'GM only';
    case 'players':
      return e.audience.ids.map((id) => state.players[id]?.name ?? id).join(', ') || 'Nobody';
  }
}

/** Läsbar rad för ett event: typen och datan med id översatta till namn. */
export function describeEvent(state: GameState, content: Content, e: RoundEvent): string {
  const data = Object.entries(e.data ?? {})
    .filter(([k]) => k !== 'note')
    .map(([k, v]) => `${humanize(k).toLowerCase()} ${valueText(state, content, v)}`);
  const note = typeof e.data?.note === 'string' && e.data.note ? ` (${e.data.note})` : '';
  return `${humanize(e.kind)}${data.length > 0 ? `: ${data.join('; ')}` : ''}${note}`;
}

function toRundownEvent(state: GameState, content: Content, e: RoundEvent): RundownEvent {
  return { seq: e.seq, phase: e.phase, kind: e.kind, text: describeEvent(state, content, e), audience: audienceText(state, e) };
}

/**
 * Bygger genomgången. `state` används bara för namn (helst state efter ronden,
 * så att nya minions finns med). Spelare utan lista får en tom rad.
 */
export function buildRoundRundown(
  state: GameState,
  round: number,
  submissions: Readonly<Record<string, Submission>>,
  events: readonly RoundEvent[],
  content: Content,
): RoundRundown {
  const byEntry = new Map<string, RoundEvent[]>();
  const byPlayer = new Map<string, RoundEvent[]>();
  const general: RoundEvent[] = [];
  const add = (m: Map<string, RoundEvent[]>, k: string, e: RoundEvent) => m.set(k, [...(m.get(k) ?? []), e]);
  const actionOf = (entryId: string) => {
    const [pid, i] = entryId.split('#');
    return submissions[pid!]?.actions[Number(i)]?.actionId;
  };
  // `action_observed` saknar spelare och rad (spelarna ska inte se vem). Det skapas
  // precis innan radens handler körs, så det hör till nästa event med en rad.
  let observed: RoundEvent[] = [];
  for (const e of [...events].sort((a, b) => a.seq - b.seq)) {
    if (e.kind === 'action_observed' && !e.entryId) {
      observed.push(e);
      continue;
    }
    if (e.entryId) {
      for (const o of observed) {
        if (o.data?.actionId === actionOf(e.entryId)) add(byEntry, e.entryId, o);
        else general.push(o);
      }
      observed = [];
      add(byEntry, e.entryId, e);
    } else if (e.playerId) add(byPlayer, e.playerId, e);
    else general.push(e);
  }
  general.push(...observed);
  for (const list of byEntry.values()) list.sort((a, b) => a.seq - b.seq);
  general.sort((a, b) => a.seq - b.seq);

  const players = sortedIds(state.players).map((pid): RundownPlayer => {
    const sub = submissions[pid];
    const entries = (sub?.actions ?? []).map((action, index): RundownEntry => {
      const entryId = `${pid}#${index}`;
      const evs = byEntry.get(entryId) ?? [];
      const has = (k: string) => evs.find((e) => e.kind === k);
      const rejected = has('action_rejected');
      const failed = has('action_failed');
      const status: RundownStatus = rejected
        ? 'rejected'
        : failed
          ? 'failed'
          : has('interrupt_opened') && !has('action_resolved')
            ? 'awaiting'
            : has('action_resolved') || has('resolved_immediately')
              ? 'resolved'
              : 'not_reached';
      const reason = (rejected?.data?.reason ?? failed?.data?.reason ?? null) as string | null;
      const performer =
        action.performer.kind === 'vampire' ? 'Vampire' : nameOf(state, content, action.performer.minionId);
      return {
        entryId,
        slot: index + 1,
        actionId: action.actionId,
        actionName: ACTION_CATALOG[action.actionId]?.name ?? action.actionId,
        performer,
        params: Object.entries(action.params ?? {}).map(([key, v]) => ({ key: humanize(key), value: valueText(state, content, v) })),
        status,
        reason: typeof reason === 'string' ? reason : null,
        refund: typeof failed?.data?.refund === 'number' ? failed.data.refund : 0,
        struck: rejected?.data?.struck === true,
        events: evs.map((e) => toRundownEvent(state, content, e)),
      };
    });
    return {
      playerId: pid,
      name: state.players[pid]!.name,
      submitted: sub !== undefined,
      locked: sub?.locked === true,
      royalPrivilegesToSpend: sub?.royalPrivilegesToSpend ?? 0,
      votes: { ...(sub?.votes ?? {}) },
      entries,
      events: (byPlayer.get(pid) ?? []).map((e) => toRundownEvent(state, content, e)),
    };
  });
  return { round, players, general: general.map((e) => toRundownEvent(state, content, e)) };
}

/** En vampyr som GM ser den: sann identitet och alla resurser. */
export interface GmPlayerSummary {
  playerId: string;
  name: string;
  clan: string;
  faction: string;
  title: string | null;
  /** Förklädnaden för en dold Archbishop. */
  disguise: string | null;
  status: string;
  location: string | null;
  locationName: string | null;
  blood: number;
  vp: number;
  royalPrivileges: number;
  minions: { id: string; name: string; type: string; level: number; location: string }[];
  artifacts: string[];
  controls: string[];
}

export function gmPlayerSummaries(state: GameState, content: Content): GmPlayerSummary[] {
  return sortedIds(state.players).map((pid) => {
    const p = state.players[pid]!;
    return {
      playerId: pid,
      name: p.name,
      clan: p.clan,
      faction: p.faction,
      title: p.title,
      disguise: p.disguise ? p.disguise.title : null,
      status: p.status,
      location: p.location,
      locationName: p.location ? (state.cities[p.location]?.name ?? p.location) : null,
      blood: p.blood,
      vp: playerVp(p),
      royalPrivileges: p.royalPrivileges,
      minions: minionsOwnedBy(state, pid).map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type,
        level: m.level,
        location: state.cities[m.location]?.name ?? m.location,
      })),
      artifacts: artifactsHeldBy(state, { kind: 'player', id: pid }).map((a) => content.artifacts[a.definition]?.name ?? a.definition),
      controls: sortedIds(state.cities)
        .filter((cid) => state.cities[cid]!.controllerId === pid)
        .map((cid) => state.cities[cid]!.name),
    };
  });
}

export interface GmCitySummary {
  cityId: string;
  name: string;
  controller: string | null;
  contested: string[];
  stability: number;
  masquerade: number;
  intercept: number;
  bloodFlow: number;
  problems: string[];
  specials: string[];
  sabbatBase: number | null;
}

export function gmCitySummaries(state: GameState): GmCitySummary[] {
  return sortedIds(state.cities).map((cid) => {
    const c = state.cities[cid]!;
    return {
      cityId: cid,
      name: c.name,
      controller: c.controllerId ? (state.players[c.controllerId]?.name ?? c.controllerId) : null,
      contested: c.contestants.map((k) => state.players[k.playerId]?.name ?? k.playerId),
      stability: c.stability,
      masquerade: c.masquerade,
      intercept: c.intercept,
      bloodFlow: c.bloodFlow,
      problems: c.problems.map((f) => f.name),
      specials: c.specials.map((f) => f.name),
      sabbatBase: state.sabbat.bases[cid]?.level ?? null,
    };
  });
}

/** En strid som GM kan följa (G8). Strid är bara ett skelett i motorn än (steg 3). */
export interface GmCombatSummary {
  combatId: string;
  city: string;
  round: number;
  attacker: string;
  defender: string;
  step: string;
  pressCount: number;
  rolls: { attacker: number[]; defender: number[] }[];
  outcome: string | null;
}

export function gmCombatSummaries(state: GameState): GmCombatSummary[] {
  const who = (k: { kind: 'player' | 'minion'; id: string }) =>
    k.kind === 'player' ? (state.players[k.id as PlayerId]?.name ?? k.id) : (state.minions[k.id as MinionId]?.name ?? k.id);
  return sortedIds(state.combats).map((id) => {
    const c = state.combats[id]!;
    return {
      combatId: id,
      city: state.cities[c.cityId]?.name ?? c.cityId,
      round: c.createdRound,
      attacker: who(c.attacker.combatant),
      defender: who(c.defender.combatant),
      step: c.step,
      pressCount: c.pressCount,
      rolls: c.rolls.map((r) => ({ attacker: [...r.attacker], defender: [...r.defender] })),
      outcome:
        c.outcome === null
          ? null
          : c.outcome.kind === 'deal'
            ? 'Deal'
            : `${c.outcome.winner === 'attacker' ? 'Attacker' : 'Defender'} won${c.outcome.woundRoll !== null ? `, wound roll ${c.outcome.woundRoll}` : ''}`,
    };
  });
}
