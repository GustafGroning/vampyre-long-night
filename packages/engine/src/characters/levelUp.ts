/**
 * Level up under kampanjen: EXP-köp via Grow in Power (gd:1167, 2.0 "Grow in
 * power": "Get 1 EXP for every 50 blood spent. Spend the EXP as you make this
 * action."). Beslut E34–E37 i docs/decisions/effects.md.
 *
 * Samma regler som vid skapandet (characters/build.ts): uppgraderingarnas
 * kostnad, max +3 per stat-uppgradering och taket på 12 EXP per kampanj.
 *
 * Allt här är rent och läser bara fält som finns både i `Player` (state) och i
 * `SelfView` (spelarens vy), så att katalogen (utkastanalysen) och effekten vid
 * upplösningen räknar likadant.
 */
import type { Content } from '../content/index.js';
import { EXP_UPGRADE_KEYS, type ExpUpgradeKey } from '../content/expUpgrades.js';
import { DISCIPLINES, type Discipline, type DisciplineLevel } from '../state/enums.js';
import type { StatModifier } from '../state/types.js';
import type { ExpPurchase } from './types.js';

/** Det som avgör vilka uppgraderingar en vampyr kan köpa. */
export interface LevelUpStatus {
  /** Spenderad EXP hittills i kampanjen, skapandet inräknat. */
  spentTotal: number;
  disciplines: Partial<Record<Discipline, DisciplineLevel>>;
  /** Antal köp per stat-uppgradering (från modifiers med källa `exp:<key>`). */
  statPurchases: Partial<Record<ExpUpgradeKey, number>>;
}

export interface LevelUpSource {
  readonly exp: { readonly spentTotal: number };
  readonly disciplines: Readonly<Partial<Record<Discipline, DisciplineLevel>>>;
  readonly modifiers: readonly StatModifier[];
}

export const expSource = (key: ExpUpgradeKey): string => `exp:${key}`;

export function levelUpStatus(src: LevelUpSource, content: Content): LevelUpStatus {
  const statPurchases: Partial<Record<ExpUpgradeKey, number>> = {};
  for (const key of EXP_UPGRADE_KEYS) {
    const def = content.expUpgrades[key];
    if (def.stat === null) continue;
    const n = src.modifiers
      .filter((m) => m.source === expSource(key) && m.stat === def.stat!.stat && m.expiresAfterRound === null)
      .reduce((sum, m) => sum + m.amount, 0);
    if (n > 0) statPurchases[key] = n;
  }
  return { spentTotal: src.exp.spentTotal, disciplines: { ...src.disciplines }, statPurchases };
}

export const remainingExp = (s: LevelUpStatus, content: Content): number =>
  Math.max(0, content.rules.expLifetimeCap - s.spentTotal);

/** Discipliner som går att lära (Extra discipline) eller bemästra (Mastered discipline). */
export function disciplineOptions(s: LevelUpStatus, upgrade: 'extra_discipline' | 'mastered_discipline'): Discipline[] {
  return upgrade === 'extra_discipline'
    ? DISCIPLINES.filter((d) => s.disciplines[d] === undefined)
    : DISCIPLINES.filter((d) => s.disciplines[d] === 'basic');
}

/**
 * Varför uppgraderingen inte går att köpa just nu (utan disciplinvalet), eller
 * null. `budget` = EXP som får användas till den (resten av taket).
 */
export function upgradeProblem(s: LevelUpStatus, content: Content, key: ExpUpgradeKey, budget = remainingExp(s, content)): string | null {
  const def = content.expUpgrades[key];
  if (def === undefined) return `Unknown upgrade "${String(key)}"`;
  if (def.cost > budget) {
    return budget < remainingExp(s, content)
      ? `${def.name} costs ${def.cost} EXP, too much with the other upgrades`
      : `${def.name} costs ${def.cost} EXP; ${remainingExp(s, content)} EXP left of the ${content.rules.expLifetimeCap} per campaign`;
  }
  if (def.stat !== null && (s.statPurchases[key] ?? 0) >= def.stat.maxPurchases) {
    return `${def.name} can be bought at most ${def.stat.maxPurchases} times`;
  }
  if (key === 'extra_discipline' && disciplineOptions(s, key).length === 0) return 'You already have every discipline';
  if (key === 'mastered_discipline' && disciplineOptions(s, key).length === 0) return 'No discipline left to master';
  return null;
}

/** Problemet med ett helt köp (med disciplin), eller null. */
export function purchaseProblem(s: LevelUpStatus, content: Content, p: ExpPurchase): string | null {
  const problem = upgradeProblem(s, content, p.upgrade);
  if (problem) return problem;
  if (p.upgrade === 'extra_discipline' || p.upgrade === 'mastered_discipline') {
    if (!disciplineOptions(s, p.upgrade).includes(p.discipline)) {
      return p.upgrade === 'extra_discipline'
        ? `Cannot learn ${String(p.discipline)}: already known or unknown`
        : `Cannot master ${String(p.discipline)}: not known or already mastered`;
    }
  }
  return null;
}

/** Statusen efter köpet. Förutsätter att `purchaseProblem` gav null. */
export function applyPurchase(s: LevelUpStatus, content: Content, p: ExpPurchase): LevelUpStatus {
  const def = content.expUpgrades[p.upgrade];
  const next: LevelUpStatus = {
    spentTotal: s.spentTotal + def.cost,
    disciplines: { ...s.disciplines },
    statPurchases: { ...s.statPurchases },
  };
  if (p.upgrade === 'extra_discipline') next.disciplines[p.discipline] = 'basic';
  else if (p.upgrade === 'mastered_discipline') next.disciplines[p.discipline] = 'mastered';
  else if (def.stat !== null) next.statPurchases[p.upgrade] = (s.statPurchases[p.upgrade] ?? 0) + 1;
  return next;
}

// ---------------------------------------------------------------------------
// Grow in Power: köpen i en entrys params

/** Params-nycklarna: `count`, sedan `upgrade_1`, `discipline_1`, `upgrade_2` … */
export const GROW_COUNT = 'count';
export const growUpgradeKey = (i: number): string => `upgrade_${i}`;
export const growDisciplineKey = (i: number): string => `discipline_${i}`;
export const needsDiscipline = (k: string): k is 'extra_discipline' | 'mastered_discipline' =>
  k === 'extra_discipline' || k === 'mastered_discipline';

type Params = Readonly<Record<string, unknown>> | undefined;

/**
 * Köpen som går att läsa ur params, i ordning. Slutar vid första ofullständiga
 * eller okända köpet (`complete: false`).
 */
export function growPurchases(params: Params): { purchases: ExpPurchase[]; complete: boolean } {
  const count = params?.[GROW_COUNT];
  const purchases: ExpPurchase[] = [];
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return { purchases, complete: false };
  for (let i = 1; i <= count; i++) {
    const upgrade = params?.[growUpgradeKey(i)];
    if (typeof upgrade !== 'string' || !(EXP_UPGRADE_KEYS as readonly string[]).includes(upgrade)) {
      return { purchases, complete: false };
    }
    if (needsDiscipline(upgrade)) {
      const discipline = params?.[growDisciplineKey(i)];
      if (typeof discipline !== 'string') return { purchases, complete: false };
      purchases.push({ upgrade, discipline: discipline as Discipline });
    } else {
      purchases.push({ upgrade } as ExpPurchase);
    }
  }
  return { purchases, complete: true };
}

export const purchasesExp = (content: Content, purchases: readonly ExpPurchase[]): number =>
  purchases.reduce((sum, p) => sum + (content.expUpgrades[p.upgrade]?.cost ?? 0), 0);
