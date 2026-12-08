/**
 * GM:s rättelser av en rond innan den godkänns (G4). Justeringarna läggs på
 * resultatet av upplösningen; samma lista ger alltid samma state och events.
 */
import { CITY_STATS, type CityStat } from '../state/enums.js';
import type { CityId, PlayerId } from '../state/ids.js';
import { cloneJson } from '../state/json.js';
import type { GameState, Mutable } from '../state/types.js';
import type { Content } from '../content/index.js';
import type { Audience, Json, PhaseId, RoundEvent } from '../round/types.js';

export type GmAdjustment =
  /** Blood till (negativt: från) spelaren. Går aldrig under 0. */
  | { readonly kind: 'blood'; readonly playerId: string; readonly amount: number; readonly note: string }
  /** VP-rad i ledgern med regeln `gm`. */
  | { readonly kind: 'vp'; readonly playerId: string; readonly amount: number; readonly note: string }
  /** Flyttar vampyren till en stad. */
  | { readonly kind: 'location'; readonly playerId: string; readonly cityId: string; readonly note: string }
  /** Sätter en stads permanenta värde. */
  | { readonly kind: 'city_stat'; readonly cityId: string; readonly stat: CityStat; readonly value: number; readonly note: string }
  /** Ny controller (null = okontrollerad). Influence nollställs som vid ett controllerbyte. */
  | { readonly kind: 'city_controller'; readonly cityId: string; readonly playerId: string | null; readonly note: string };

export const GM_ADJUSTMENT_KINDS = ['blood', 'vp', 'location', 'city_stat', 'city_controller'] as const;
export const GM_NOTE_MAX = 500;
/** Så många rättelser per rond (skydd för lagringen). */
export const GM_ADJUSTMENTS_MAX = 100;

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** Fel i rättelserna mot ett state (efter upplösningen). Tom lista = giltiga. */
export function validateGmAdjustments(state: GameState, adjustments: readonly GmAdjustment[], content: Content): string[] {
  const out: string[] = [];
  if (adjustments.length > GM_ADJUSTMENTS_MAX) return [`At most ${GM_ADJUSTMENTS_MAX} corrections per round`];
  adjustments.forEach((a, i) => {
    const at = `Correction ${i + 1}`;
    if (typeof a.note !== 'string' || a.note.length > GM_NOTE_MAX) out.push(`${at}: the note is too long`);
    const player = 'playerId' in a && a.playerId !== null ? state.players[a.playerId as PlayerId] : undefined;
    switch (a.kind) {
      case 'blood':
      case 'vp':
        if (!player) out.push(`${at}: unknown vampire`);
        if (!isInt(a.amount) || a.amount === 0) out.push(`${at}: the amount must be a whole number other than 0`);
        return;
      case 'location':
        if (!player) out.push(`${at}: unknown vampire`);
        else if (player.status === 'burned') out.push(`${at}: ${player.name} is burned`);
        if (!state.cities[a.cityId as CityId]) out.push(`${at}: unknown city`);
        return;
      case 'city_stat': {
        if (!state.cities[a.cityId as CityId]) out.push(`${at}: unknown city`);
        if (!(CITY_STATS as readonly string[]).includes(a.stat)) out.push(`${at}: unknown city stat`);
        const max = a.stat === 'stability' || a.stat === 'masquerade' ? content.rules.cityStatMax : 1000;
        if (!isInt(a.value) || a.value < 0 || a.value > max) out.push(`${at}: the value must be 0–${max}`);
        return;
      }
      case 'city_controller':
        if (!state.cities[a.cityId as CityId]) out.push(`${at}: unknown city`);
        if (a.playerId !== null && !player) out.push(`${at}: unknown vampire`);
        return;
      default:
        out.push(`${at}: unknown correction`);
    }
  });
  return out;
}

export interface AdjustedRound {
  state: GameState;
  /** Events `gm_adjustment`, numrerade efter rondens sista event. */
  events: RoundEvent[];
}

/**
 * Lägger GM:s rättelser på en löst rond. `round` är den lösta ronden (eventens
 * rond), `startSeq` nästa lediga seq. Spelarens egna rättelser syns bara för
 * henne; stadsändringar är publika (stadens värden är publika).
 */
export function applyGmAdjustments(
  state: GameState,
  round: number,
  adjustments: readonly GmAdjustment[],
  startSeq: number,
  content: Content,
): AdjustedRound {
  const errors = validateGmAdjustments(state, adjustments, content);
  if (errors.length > 0) throw new Error(errors.join('. '));
  const s = cloneJson(state) as Mutable<GameState>;
  const events: RoundEvent[] = [];
  const phase: PhaseId = '5d_advance_round';
  const push = (data: { [key: string]: Json }, audience: Audience, playerId?: string) => {
    const ev: RoundEvent = { seq: startSeq + events.length, round, phase, kind: 'gm_adjustment', data, audience };
    if (playerId) ev.playerId = playerId as PlayerId;
    events.push(ev);
  };
  const toPlayer = (id: string): Audience => ({ kind: 'players', ids: [id as PlayerId] });
  const PUBLIC: Audience = { kind: 'public' };

  for (const a of adjustments) {
    switch (a.kind) {
      case 'blood': {
        const p = s.players[a.playerId as PlayerId]!;
        const amount = a.amount >= 0 ? a.amount : -Math.min(p.blood, -a.amount);
        p.blood += amount;
        push({ correction: 'blood', amount, note: a.note }, toPlayer(a.playerId), a.playerId);
        break;
      }
      case 'vp': {
        const p = s.players[a.playerId as PlayerId]!;
        p.vpLedger.push({ round, amount: a.amount, rule: 'gm', ref: a.note.slice(0, 100) });
        push({ correction: 'vp', amount: a.amount, note: a.note }, toPlayer(a.playerId), a.playerId);
        break;
      }
      case 'location': {
        const p = s.players[a.playerId as PlayerId]!;
        const from = p.location;
        p.location = a.cityId as CityId;
        push({ correction: 'location', from, to: a.cityId, note: a.note }, toPlayer(a.playerId), a.playerId);
        break;
      }
      case 'city_stat': {
        const c = s.cities[a.cityId as CityId]!;
        const from = c[a.stat];
        c[a.stat] = a.value;
        push({ correction: 'city_stat', cityId: a.cityId, stat: a.stat, from, to: a.value, note: a.note }, PUBLIC);
        break;
      }
      case 'city_controller': {
        const c = s.cities[a.cityId as CityId]!;
        const from = c.controllerId;
        c.controllerId = a.playerId as PlayerId | null;
        if (from !== c.controllerId) c.influence = 0;
        push({ correction: 'city_controller', cityId: a.cityId, from, to: a.playerId, note: a.note }, PUBLIC);
        break;
      }
    }
  }
  return { state: s as GameState, events };
}
