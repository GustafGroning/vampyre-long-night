/**
 * GM skriver en egen debatt (G10) av samma effektprimitiver som biblioteket:
 * kostnad för en action, stadsvärde, blood och VP. Motorn kontrollerar reglerna
 * (2–4 alternativ, ett Inner Circle-alternativ) och felen visas här.
 */
import { useState } from 'react';
import type { DebateEffectSpec, VampireFilter } from '@vampyre/engine';
import type { GmDebateInput } from '@vampyre/server/api';
import { prettyKey } from './format';

const SECTS = ['camarilla', 'anarch', 'sabbat'] as const;
const TITLES = ['inner_circle', 'justicar', 'prince', 'baron'] as const;
const STATS = ['stability', 'masquerade', 'intercept', 'bloodFlow'] as const;

/** "Who" som ett val: alla, en sekt, alla utom en sekt, eller en titel. */
const WHO_CHOICES: { value: string; label: string; filter: VampireFilter }[] = [
  { value: 'all', label: 'All vampires', filter: {} },
  ...SECTS.map((s) => ({ value: `sect:${s}`, label: `${prettyKey(s)} vampires`, filter: { factions: [s] } })),
  ...SECTS.map((s) => ({ value: `not:${s}`, label: `Non-${prettyKey(s)} vampires`, filter: { excludeFactions: [s] } })),
  ...TITLES.map((t) => ({ value: `title:${t}`, label: `${prettyKey(t)}s`, filter: { titles: [t] } })),
];

const CITY_CHOICES = [{ value: 'all', label: 'All cities' }, ...SECTS.map((s) => ({ value: s, label: `${prettyKey(s)} cities` }))];

type EffectDraft = {
  kind: DebateEffectSpec['kind'];
  actionId: string;
  amount: string;
  free: boolean;
  who: string;
  rounds: string;
  permanent: boolean;
  into: string;
  stat: (typeof STATS)[number];
  cities: string;
};

type OptionDraft = { name: string; text: string; innerCircleVp: boolean; effects: EffectDraft[] };

const newEffect = (actionId: string): EffectDraft => ({
  kind: 'blood',
  actionId,
  amount: '-10',
  free: false,
  who: 'all',
  rounds: '3',
  permanent: false,
  into: '',
  stat: 'stability',
  cities: 'all',
});

const scope = (v: string) => (v === 'all' ? ('all' as const) : { controllerFactions: [v as (typeof SECTS)[number]] });

function toEffect(e: EffectDraft): DebateEffectSpec {
  const who = WHO_CHOICES.find((w) => w.value === e.who)?.filter ?? {};
  const amount = Number(e.amount);
  switch (e.kind) {
    case 'action_cost':
      return {
        kind: 'action_cost',
        actionId: e.actionId,
        actionName: '',
        amount: e.free ? 'free' : amount,
        who,
        rounds: e.permanent ? null : Number(e.rounds),
        ...(e.into ? { intoCities: scope(e.into) } : {}),
      };
    case 'city_stat':
      return { kind: 'city_stat', stat: e.stat, amount, cities: scope(e.cities) };
    case 'blood':
    case 'vp':
      return { kind: e.kind, amount, who };
  }
}

function EffectEditor({
  effect,
  actions,
  onChange,
  onRemove,
  label,
}: {
  effect: EffectDraft;
  actions: { id: string; name: string }[];
  onChange: (e: EffectDraft) => void;
  onRemove: () => void;
  label: string;
}) {
  const set = (patch: Partial<EffectDraft>) => onChange({ ...effect, ...patch });
  return (
    <fieldset className="gm-effect">
      <legend>{label}</legend>
      <select aria-label={`${label} kind`} value={effect.kind} onChange={(e) => set({ kind: e.target.value as EffectDraft['kind'] })}>
        <option value="blood">Blood to vampires</option>
        <option value="vp">VP to vampires</option>
        <option value="action_cost">Action cost</option>
        <option value="city_stat">City stat</option>
      </select>
      {effect.kind === 'action_cost' && (
        <select aria-label={`${label} action`} value={effect.actionId} onChange={(e) => set({ actionId: e.target.value })}>
          {actions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      )}
      {effect.kind === 'city_stat' && (
        <select aria-label={`${label} stat`} value={effect.stat} onChange={(e) => set({ stat: e.target.value as EffectDraft['stat'] })}>
          {STATS.map((s) => (
            <option key={s} value={s}>
              {prettyKey(s)}
            </option>
          ))}
        </select>
      )}
      {!(effect.kind === 'action_cost' && effect.free) && (
        <input
          type="number"
          step={1}
          aria-label={`${label} amount`}
          value={effect.amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
      )}
      {effect.kind === 'action_cost' && (
        <label>
          <input type="checkbox" checked={effect.free} onChange={(e) => set({ free: e.target.checked })} /> Free
        </label>
      )}
      {effect.kind !== 'city_stat' ? (
        <select aria-label={`${label} who`} value={effect.who} onChange={(e) => set({ who: e.target.value })}>
          {WHO_CHOICES.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </select>
      ) : (
        <select aria-label={`${label} cities`} value={effect.cities} onChange={(e) => set({ cities: e.target.value })}>
          {CITY_CHOICES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      {effect.kind === 'action_cost' && (
        <>
          <label>
            <input type="checkbox" checked={effect.permanent} onChange={(e) => set({ permanent: e.target.checked })} /> Permanent
          </label>
          {!effect.permanent && (
            <label>
              Rounds
              <input type="number" min={1} value={effect.rounds} onChange={(e) => set({ rounds: e.target.value })} />
            </label>
          )}
          <select aria-label={`${label} only into`} value={effect.into} onChange={(e) => set({ into: e.target.value })}>
            <option value="">Anywhere</option>
            {SECTS.map((s) => (
              <option key={s} value={s}>
                Only into {prettyKey(s)} cities
              </option>
            ))}
          </select>
        </>
      )}
      <button type="button" onClick={onRemove}>
        Remove effect
      </button>
    </fieldset>
  );
}

const newOption = (n: number, ic = false): OptionDraft => ({ name: `Option ${n}`, text: '', innerCircleVp: ic, effects: [] });

export function DebateForm({
  actions,
  onSubmit,
  onCancel,
}: {
  actions: { id: string; name: string }[];
  onSubmit: (d: GmDebateInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [options, setOptions] = useState<OptionDraft[]>([newOption(1, true), newOption(2)]);
  const firstAction = actions.find((a) => a.id === 'move')?.id ?? actions[0]?.id ?? '';
  const setOption = (i: number, patch: Partial<OptionDraft>) => setOptions(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  return (
    <form
      className="gm-debate-form"
      aria-label="Write a debate"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          title,
          text,
          options: options.map((o) => ({ name: o.name, text: o.text, innerCircleVp: o.innerCircleVp, effects: o.effects.map(toEffect) })),
        });
      }}
    >
      <label>
        Title
        <input type="text" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />
      </label>
      <label>
        Introduction
        <textarea value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} />
      </label>
      {options.map((o, i) => (
        <fieldset key={i} className="gm-option">
          <legend>Option {i + 1}</legend>
          <label>
            Name
            <input type="text" value={o.name} maxLength={200} onChange={(e) => setOption(i, { name: e.target.value })} required />
          </label>
          <label>
            Text the players read
            <textarea value={o.text} maxLength={2000} onChange={(e) => setOption(i, { text: e.target.value })} />
          </label>
          <label>
            <input
              type="radio"
              name="inner-circle-vp"
              checked={o.innerCircleVp}
              onChange={() => setOptions(options.map((x, j) => ({ ...x, innerCircleVp: j === i })))}
            />{' '}
            Gives the Inner Circle 1 VP
          </label>
          {o.effects.map((e, j) => (
            <EffectEditor
              key={j}
              label={`Option ${i + 1} effect ${j + 1}`}
              effect={e}
              actions={actions}
              onChange={(ne) => setOption(i, { effects: o.effects.map((x, k) => (k === j ? ne : x)) })}
              onRemove={() => setOption(i, { effects: o.effects.filter((_, k) => k !== j) })}
            />
          ))}
          <div className="gm-buttons">
            {o.effects.length < 6 && (
              <button type="button" onClick={() => setOption(i, { effects: [...o.effects, newEffect(firstAction)] })}>
                Add effect
              </button>
            )}
            {options.length > 2 && (
              <button type="button" onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                Remove option
              </button>
            )}
          </div>
        </fieldset>
      ))}
      <div className="gm-buttons">
        {options.length < 4 && (
          <button type="button" onClick={() => setOptions([...options, newOption(options.length + 1)])}>
            Add option
          </button>
        )}
        <button type="submit" className="gm-primary">
          Save debate
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
