/**
 * Grow in Power i katalogen: valen (hur många uppgraderingar, vilka, vilken
 * disciplin) och kraven, räknade från spelarens vy (E34–E37).
 *
 * Tidigare Grow in Power-entries i samma lista räknas in, så att två entries
 * inte kan köpa samma disciplin eller tillsammans gå över taket.
 */
import { EXP_UPGRADE_KEYS, type ExpUpgradeKey } from '../content/expUpgrades.js';
import {
  GROW_COUNT,
  applyPurchase,
  disciplineOptions,
  growDisciplineKey,
  growPurchases,
  growUpgradeKey,
  levelUpStatus,
  needsDiscipline,
  purchaseProblem,
  remainingExp,
  upgradeProblem,
  type LevelUpStatus,
} from '../characters/levelUp.js';
import type { Discipline } from '../state/enums.js';
import type { CatalogContext, ParamSpec } from './types.js';

export const GROW_IN_POWER = 'grow_in_power';

/** Statusen inför entryn: vyn plus köpen i tidigare Grow in Power-entries i listan. */
export function statusBeforeEntry(ctx: CatalogContext): LevelUpStatus {
  let s = levelUpStatus(ctx.view.me, ctx.content);
  for (let i = 0; i < ctx.index; i++) {
    const a = ctx.list[i];
    if (a?.actionId !== GROW_IN_POWER) continue;
    for (const p of growPurchases(a.params).purchases) {
      if (purchaseProblem(s, ctx.content, p) !== null) break;
      s = applyPurchase(s, ctx.content, p);
    }
  }
  return s;
}

export function growInPowerParams(ctx: CatalogContext): ParamSpec[] {
  const { content } = ctx;
  let s = statusBeforeEntry(ctx);
  const left = remainingExp(s, content);
  const specs: ParamSpec[] = [
    {
      key: GROW_COUNT,
      label: 'Upgrades to buy',
      kind: 'number',
      range: () => ({ min: 1, max: Math.max(1, left), step: 1 }),
    },
  ];
  const count = ctx.action.params?.[GROW_COUNT];
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > Math.max(1, left)) return specs;

  const params = ctx.action.params ?? {};
  for (let i = 1; i <= count; i++) {
    const before = s;
    // Varje senare köp kostar minst 1 EXP: lämna plats för dem.
    const budget = remainingExp(before, content) - (count - i);
    specs.push({
      key: growUpgradeKey(i),
      label: count === 1 ? 'Upgrade' : `Upgrade ${i} of ${count}`,
      kind: 'choice',
      options: () =>
        EXP_UPGRADE_KEYS.map((k) => {
          const def = content.expUpgrades[k];
          const problem = upgradeProblem(before, content, k, budget);
          return {
            value: k,
            label: def.name,
            hint: `${def.cost} EXP, ${def.cost * content.rules.bloodPerExp} blood: ${def.text}`,
            ...(problem !== null ? { disabledReason: problem } : {}),
          };
        }),
    });
    const upgrade = params[growUpgradeKey(i)];
    if (typeof upgrade !== 'string' || !(EXP_UPGRADE_KEYS as readonly string[]).includes(upgrade)) return specs;
    if (upgradeProblem(before, content, upgrade as ExpUpgradeKey, budget) !== null) return specs;
    if (needsDiscipline(upgrade)) {
      specs.push({
        key: growDisciplineKey(i),
        label: upgrade === 'extra_discipline' ? 'Discipline to learn' : 'Discipline to master',
        kind: 'choice',
        options: () => disciplineOptions(before, upgrade).map((d) => ({ value: d, label: content.disciplines[d].name })),
      });
      const d = params[growDisciplineKey(i)];
      if (typeof d !== 'string' || !disciplineOptions(before, upgrade).includes(d as Discipline)) return specs;
      s = applyPurchase(before, content, { upgrade, discipline: d as Discipline });
    } else {
      s = applyPurchase(before, content, { upgrade } as Parameters<typeof applyPurchase>[2]);
    }
  }
  return specs;
}

/** Spärren för hela aktionen: taket nått (gd:861). */
export function growInPowerEligible(ctx: CatalogContext): string | null {
  const s = statusBeforeEntry(ctx);
  if (remainingExp(s, ctx.content) === 0) return `Max ${ctx.content.rules.expLifetimeCap} EXP per campaign`;
  return null;
}
