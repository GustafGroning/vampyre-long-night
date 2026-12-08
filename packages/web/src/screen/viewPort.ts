/**
 * Porten mot motorns actionkatalog och kartvy. Allt räknas från spelarens
 * `PlayerView` (motorns `listAvailableActions`, `nextParam`, `analyzeDraft`),
 * så samma kod fungerar i klienten och på servern och kan aldrig visa dold
 * information. Bara inlämningen (`submit`/`unlock`) behöver något mer än vyn.
 */
import {
  ACTION_CATALOG,
  analyzeDraft,
  listAvailableActions,
  nextParam,
  projectPositions,
  sabbatMembersInView,
  type ActionRegistry,
  type BudgetBreakdown,
  type Json,
  type Content,
  type MinionId,
  type ParamRequest,
  type PlayerView,
  type SubmittedAction,
} from '@vampyre/engine';
import { buildArtifactEntries } from './artifactsModel';
import { buildCityEntries } from './citiesModel';
import { clanSummary } from './clanModel';
import { buildMapModel } from './mapModel';
import { buildSocietyModel } from './societyModel';
import type {
  ConfirmResult,
  DraftAction,
  DraftAnalysis,
  DraftExtras,
  MainScreenData,
  Params,
  PerformerRef,
  PlayerScreenPort,
  RoyalPrivilegeInfo,
  SabbatSchemeInfo,
  TargetStep,
} from './model';

export interface ViewPortOptions {
  view: PlayerView;
  content: Content;
  registry?: ActionRegistry;
  /** Lämnar in listan. Lokalt: motorns submitActions; i spelet: servern. */
  submit: (actions: SubmittedAction[], extras: DraftExtras) => ConfirmResult | Promise<ConfirmResult>;
  unlock: () => void | Promise<void>;
  isLocked: () => boolean;
  /** Redan inlämnad lista i ronden (från servern efter omladdning). */
  submitted?: {
    actions: readonly SubmittedAction[];
    royalPrivilegesToSpend: number;
    votes?: Record<string, number>;
    sabbatScheme?: Record<string, number>;
  } | null;
}

export function toSubmitted(a: Pick<DraftAction, 'uid' | 'actionId' | 'performer' | 'params'>): SubmittedAction {
  return {
    key: a.uid,
    actionId: a.actionId,
    performer: a.performer.kind === 'vampire' ? { kind: 'vampire' } : { kind: 'minion', minionId: a.performer.minionId as MinionId },
    params: Object.fromEntries(Object.entries(a.params).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])),
  };
}

/** Röster utan nollor; undefined om inga röster läggs. */
export function nonZero(votes: Record<string, number> | undefined): Record<string, number> | undefined {
  const out = Object.fromEntries(Object.entries(votes ?? {}).filter(([, n]) => n !== 0));
  return Object.keys(out).length > 0 ? out : undefined;
}

export function toStep(r: ParamRequest): TargetStep {
  if (r.kind === 'number') {
    const range = r.range ?? { min: 0, max: Number.MAX_SAFE_INTEGER, step: 1 };
    return { kind: 'number', param: r.key, label: r.label, ...range };
  }
  if (r.kind === 'text') return { kind: 'text', param: r.key, label: r.label, ...(r.maxWords !== undefined ? { maxWords: r.maxWords } : {}) };
  return {
    kind: 'select',
    param: r.key,
    label: r.label,
    options: (r.options ?? []).map((o) => ({
      value: o.value,
      label: o.label,
      ...(o.hint ? { hint: o.hint } : {}),
      ...(o.disabledReason !== undefined ? { disabledReason: o.disabledReason } : {}),
    })),
    ...(r.multiple ? { multiple: { ...r.multiple } } : {}),
  };
}

export function titleLabel(view: PlayerView, content: Content): string | null {
  const me = view.me;
  if (!me.title) return null;
  const name = content.titles[me.title].name;
  const domain = me.domain[0] ? view.cities.find((c) => c.id === me.domain[0])?.name : undefined;
  const ofDomain = (me.title === 'prince' || me.title === 'baron') && domain ? ` of ${domain}` : '';
  const disguise = me.disguise ? ` (as ${content.titles[me.disguise.title].name})` : '';
  return `${name}${ofDomain}${disguise}`;
}

/**
 * Royal Privileges för panelen, räknat från motorns budget.
 * `maxUseful`: med ett tak (torpor, Invite) ger bara de som ryms under taket en action.
 * `needed`: så många som krävs för att listans vampyraktioner ska rymmas.
 */
export function royalPrivilegeInfo(
  available: number,
  spending: number,
  budget: BudgetBreakdown,
  apUsed: number,
): RoyalPrivilegeInfo {
  const withoutRp = budget.base + budget.sabbatScheme + budget.bonus;
  const maxUseful = budget.cap === null ? available : Math.max(0, Math.min(available, budget.cap - withoutRp));
  const totalWithoutRp = budget.cap === null ? withoutRp : Math.min(withoutRp, budget.cap);
  const needed = Math.min(maxUseful, Math.max(0, apUsed - totalWithoutRp));
  return { available, spending, maxUseful, needed };
}

/** Varningar när spelaren spenderar Royal Privileges som inte ger något. */
export function royalPrivilegeWarnings(rp: RoyalPrivilegeInfo): string[] {
  if (rp.spending > rp.maxUseful) {
    return [`Only ${rp.maxUseful} of ${rp.spending} Royal Privileges give an extra action this round, but all are spent`];
  }
  if (rp.spending > rp.needed) {
    return [`You are spending ${rp.spending} Royal Privileges but the list needs ${rp.needed}`];
  }
  return [];
}

/**
 * Sabbat schemes för panelen: Sabbat-spelarna så som spelaren ser dem (dolda
 * Archbishops bara för Sabbat), högst X+1 och spelarens egen andel. null för
 * andra än Sabbat.
 */
export function sabbatSchemeInfo(view: PlayerView, scheme: Record<string, number> | undefined): SabbatSchemeInfo | null {
  const ids = sabbatMembersInView(view);
  if (ids.length === 0) return null;
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? id;
  const members = [...ids]
    .sort((a, b) => (a === view.me.id ? -1 : b === view.me.id ? 1 : name(a).localeCompare(name(b))))
    .map((id) => ({ id, name: name(id), you: id === view.me.id }));
  const allocated = Object.values(scheme ?? {}).reduce((s, n) => s + n, 0);
  return { members, max: ids.length + 1, allocated, mine: scheme?.[view.me.id] ?? 0 };
}

/** Visningstexten för ett val, som ActionComposer sätter den när spelaren väljer. */
function labelFor(step: TargetStep, value: Json): string {
  if (step.kind === 'number') return String(value);
  if (step.kind === 'text') return `”${String(value)}”`;
  if (Array.isArray(value)) {
    return step.options.filter((o) => value.includes(o.value)).map((o) => o.label).join(' + ') || 'none';
  }
  return step.options.find((o) => o.value === value)?.label ?? String(value);
}

/**
 * Bygger tillbaka en inlämnad lista till rader med visningstexter (P7). Servern
 * sparar bara motorns `SubmittedAction`; texterna räknas fram igen genom att
 * spela upp målvalen (`nextParam`) mot vyn, val för val, i listans ordning.
 * Entryns `key` blir radens uid, så pekare mellan rader håller.
 */
export function restoreDraft(
  view: PlayerView,
  content: Content,
  actions: readonly SubmittedAction[],
  registry: ActionRegistry = ACTION_CATALOG,
): DraftAction[] {
  const out: DraftAction[] = [];
  actions.forEach((a, i) => {
    const params = (a.params ?? {}) as Record<string, Json>;
    const performer: PerformerRef = a.performer.kind === 'vampire' ? { kind: 'vampire' } : { kind: 'minion', minionId: a.performer.minionId };
    const uid = a.key ?? `restored-${i + 1}`;
    const paramLabels: Record<string, string> = {};
    const partial: Record<string, Json> = {};
    const before = out.map(toSubmitted);
    for (let guard = 0; guard < 20; guard++) {
      const list = [...before, { ...a, params: { ...partial } }];
      const r = nextParam(view, content, list, list.length - 1, registry);
      if (!r || !(r.key in params)) break;
      const value = params[r.key]!;
      paramLabels[r.key] = labelFor(toStep(r), value);
      partial[r.key] = value;
    }
    out.push({ uid, actionId: a.actionId, performer, params: params as Params, paramLabels });
  });
  return out;
}

export function createViewPort(opts: ViewPortOptions): PlayerScreenPort {
  const { view, content } = opts;
  const registry = opts.registry ?? ACTION_CATALOG;
  const cityName = (id: string | null | undefined) => (id ? (view.cities.find((c) => c.id === id)?.name ?? id) : 'unknown location');
  const minionName = (id: string) => view.me.minions.find((m) => m.id === id)?.name ?? id;
  const performerName = (p: PerformerRef) => (p.kind === 'vampire' ? view.me.name : minionName(p.minionId));

  /** Radtext: "Move från North till South", "Bleed i North", "Give: Molly Finch, 20". */
  const describe = (list: readonly DraftAction[], i: number): string => {
    const a = list[i]!;
    const def = registry[a.actionId];
    const name = def?.name ?? a.actionId;
    const pos = projectPositions(view, content, list.map(toSubmitted), registry, i);
    const here = a.performer.kind === 'vampire' ? pos.vampire : (pos.minions[a.performer.minionId as MinionId] ?? null);
    const labels = Object.values(a.paramLabels);
    if (def?.moves && labels.length === 1) return `${name} from ${cityName(here)} to ${labels[0]}`;
    if (labels.length > 0) return `${name}: ${labels.join(', ')}`;
    return here ? `${name} i ${cityName(here)}` : name;
  };

  const analyze = (draft: readonly DraftAction[], extras?: DraftExtras): DraftAnalysis => {
    const actions = draft.map(toSubmitted);
    const spending = extras?.royalPrivilegesToSpend ?? 0;
    const votes = nonZero(extras?.votes);
    const scheme = view.me.faction === 'sabbat' ? nonZero(extras?.sabbatScheme) : undefined;
    const a = analyzeDraft(
      view,
      content,
      { actions, royalPrivilegesToSpend: spending, ...(votes ? { votes } : {}), ...(scheme ? { sabbatScheme: { allocation: scheme } } : {}) },
      { registry },
    );
    const rp = royalPrivilegeInfo(view.me.royalPrivileges, spending, a.budget, a.ap.used);
    const byIndex = new Map(a.entries.map((e) => [e.index, e]));
    return {
      entries: draft.map((d, i) => {
        const e = byIndex.get(i);
        return {
          label: describe(draft, i),
          performerName: performerName(d.performer),
          performerKind: d.performer.kind,
          cost: e?.cost ?? null,
          income: e?.income ?? null,
          errors: (e?.errors ?? []).map((x) => x.message),
        };
      }),
      apUsed: a.ap.used,
      apTotal: a.ap.total,
      royalPrivileges: rp,
      votes: { available: a.votes.available, used: a.votes.used, open: a.votes.debateId !== null },
      sabbatScheme: sabbatSchemeInfo(view, scheme),
      minionActions: view.me.minions.map((m) => {
        const c = a.minionActions.find((x) => x.minionId === m.id);
        return { minionId: m.id, name: m.name, used: c?.used ?? 0, allowed: c?.allowed ?? 1 };
      }),
      totalCost: a.totalCost,
      totalIncome: a.totalIncome,
      errors: a.errors.filter((e) => e.entryIndex === undefined).map((e) => e.message),
      warnings: [...a.warnings.map((w) => w.message), ...royalPrivilegeWarnings(rp)],
      canConfirm: a.canConfirm,
    };
  };

  return {
    load(): MainScreenData {
      return {
        round: { round: view.round, maxRounds: view.maxRounds },
        resources: { ...view.resources },
        vampire: {
          name: view.me.name,
          titleLabel: titleLabel(view, content),
          stats: { ...view.me.stats },
          clan: clanSummary(content, view.me.clan),
          exp: { spent: view.me.exp.spentTotal, cap: content.rules.expLifetimeCap },
          disciplines: Object.entries(view.me.disciplines)
            .map(([d, level]) => ({ name: content.disciplines[d as keyof typeof content.disciplines]?.name ?? d, mastered: level === 'mastered' }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        },
        map: buildMapModel(view.map),
        artifacts: buildArtifactEntries(view, content, registry),
        cities: buildCityEntries(view, content, registry),
        society: buildSocietyModel(view),
      };
    },
    actionChoices(draft) {
      const items = listAvailableActions(view, content, draft.map(toSubmitted), { registry });
      return items.map((it) => ({
        key: `${it.performer.kind === 'vampire' ? 'vampire' : `minion:${it.performer.minionId}`}:${it.actionId}`,
        actionId: it.actionId,
        performer: it.performer.kind === 'vampire' ? { kind: 'vampire' } : { kind: 'minion', minionId: it.performer.minionId },
        performerName: performerName(
          it.performer.kind === 'vampire' ? { kind: 'vampire' } : { kind: 'minion', minionId: it.performer.minionId },
        ),
        performerKind: it.performer.kind,
        name: it.name,
        cost: it.cost,
        costVaries: it.costVaries,
        income: it.income,
        ...(it.available ? {} : { disabledReason: it.reason ?? 'Not available now' }),
      }));
    },
    nextStep(before, actionId, performer, params) {
      const list = [...before.map(toSubmitted), toSubmitted({ uid: 'new', actionId, performer, params })];
      const r = nextParam(view, content, list, list.length - 1, registry);
      return r ? toStep(r) : null;
    },
    analyze,
    confirm: async (draft, extras) => {
      const votes = nonZero(extras?.votes);
      const scheme = view.me.faction === 'sabbat' ? nonZero(extras?.sabbatScheme) : undefined;
      return opts.submit(draft.map(toSubmitted), {
        royalPrivilegesToSpend: extras?.royalPrivilegesToSpend ?? 0,
        ...(votes ? { votes } : {}),
        ...(scheme ? { sabbatScheme: scheme } : {}),
      });
    },
    unlock: async () => {
      await opts.unlock();
    },
    isLocked: opts.isLocked,
    initialDraft: () => (opts.submitted ? restoreDraft(view, content, opts.submitted.actions, registry) : []),
    initialExtras: () => ({
      royalPrivilegesToSpend: opts.submitted?.royalPrivilegesToSpend ?? 0,
      votes: { ...(opts.submitted?.votes ?? {}) },
      ...(opts.submitted?.sabbatScheme ? { sabbatScheme: { ...opts.submitted.sabbatScheme } } : {}),
    }),
  };
}
