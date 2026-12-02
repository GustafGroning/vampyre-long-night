/**
 * Vampiric Society (tidigare Ivory Tower): debattmallar och effektprimitiver.
 * Plan: docs/engine/society-plan.md. Beslut: docs/decisions/society.md (SOC1–SOC10).
 */
import type { CityStat, Faction, Title } from '../state/enums.js';

/**
 * Vilka vampyrer en effekt gäller, efter *skenbar* sekt och titel (SOC6, som V18).
 * Tomt filter = alla vampyrer. Alla angivna villkor måste stämma.
 */
export interface VampireFilter {
  readonly factions?: readonly Faction[];
  readonly excludeFactions?: readonly Faction[];
  readonly titles?: readonly Title[];
}

/** Vilka städer en effekt gäller: alla, eller de vars controller har en av sekterna (citySect). */
export type CityScope = 'all' | { readonly controllerFactions: readonly Faction[] };

export type DebateEffectSpec =
  /**
   * Aktionen kostar mer/mindre (eller inget, `free`) för de som matchar `who`.
   * `rounds`: antal ronder från och med nästa rond (SOC5); `null` = permanent.
   * `intoCities`: bara när aktionens `to` är en av de städer som matchade när
   * debatten avgjordes (Camarilla segregation, en special på städerna).
   */
  | {
      readonly kind: 'action_cost';
      readonly actionId: string;
      readonly actionName: string;
      readonly amount: number | 'free';
      readonly who: VampireFilter;
      readonly rounds: number | null;
      readonly intoCities?: CityScope;
    }
  /** Permanent ändring av städernas stat, klampad till 0..cityStatMax. */
  | { readonly kind: 'city_stat'; readonly stat: CityStat; readonly amount: number; readonly cities: CityScope }
  /** Blood till (eller från, negativt) varje matchande vampyr. Ingen går under 0. */
  | { readonly kind: 'blood'; readonly amount: number; readonly who: VampireFilter }
  /** VP till (eller från) varje matchande vampyr. */
  | { readonly kind: 'vp'; readonly amount: number; readonly who: VampireFilter };

export interface DebateOptionTemplate {
  readonly id: string;
  readonly name: string;
  /** Författad text som spelaren läser. Effektraderna genereras från `effects`. */
  readonly text: string;
  /** Inner Circle får +1 VP om alternativet vinner (gd: VP-avsnittet, SOC7). */
  readonly innerCircleVp: boolean;
  readonly effects: readonly DebateEffectSpec[];
}

export interface DebateTemplate {
  readonly key: string;
  readonly title: string;
  readonly text: string;
  /** `true` = från designerns regeldokument. `false` = provisorisk platshållare (SOC2). */
  readonly fromRulebook: boolean;
  readonly options: readonly DebateOptionTemplate[];
}

/** `OngoingEffect.key` för en bestående kostnadsändring från en debatt. */
export const SOCIETY_COST_EFFECT = 'society:action_cost';

/** `OngoingEffect.data` för SOCIETY_COST_EFFECT. Publikt (debattutfall är publika). */
export interface SocietyCostData {
  readonly debateId: string;
  readonly debateTitle: string;
  readonly optionName: string;
  readonly actionId: string;
  readonly amount: number | 'free';
  readonly who: VampireFilter;
  /** Städer där effekten gäller (aktionens `to`), eller null = överallt. */
  readonly intoCities: readonly string[] | null;
  /** Läsbar text, t.ex. "Move costs +10 blood for Camarilla vampires". */
  readonly text: string;
}
