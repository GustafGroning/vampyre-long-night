/**
 * GM:s kartredigerare: städer är noder som GM sätter ut och drar runt, och
 * grannskap är linjer mellan dem. Panelen bredvid ändrar den valda staden:
 * namn, sekt, hamn och havsregioner, stats och problems/specials.
 * Ingen design; bara flödet.
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { FACTIONS, STARTING_FEATURE_LIBRARY, type CampaignSetupConfig, type CityTemplate, type Faction, type StartingFeature } from '@vampyre/engine';
import {
  EDITOR_HEIGHT,
  EDITOR_WIDTH,
  addCity,
  addFeature,
  addSeaRegion,
  isAdjacent,
  moveCity,
  removeCity,
  removeFeature,
  removeSeaRegion,
  setCityField,
  setCitySect,
  toggleAdjacency,
  toggleSeaRegion,
  type CityField,
  type FeatureKind,
} from './setupModel';

export const SECT_LABEL: Record<Faction, string> = { camarilla: 'Camarilla', anarch: 'Anarch', sabbat: 'Sabbat' };
const R = 26;

type Mode = 'select' | 'add' | 'connect';

export function MapEditor({
  setup,
  onChange,
  homeOf,
}: {
  setup: CampaignSetupConfig;
  /** `merge`: ändringar med samma nyckel i följd blir ett steg att ångra (P30). */
  onChange: (next: CampaignSetupConfig, merge?: string) => void;
  /** Stadstitlar som börjar i staden: deras sekt gäller där (K16). */
  homeOf: (cityKey: string) => { name: string; sect: Faction } | null;
}) {
  const [mode, setMode] = useState<Mode>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ key: string; moved: boolean; id: number } | null>(null);
  const drags = useRef(0);
  const map = setup.map;
  const byKey = new Map(map.cities.map((c) => [c.key, c]));
  const city = selected ? byKey.get(selected) ?? null : null;

  const toMap = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    const rect = svg?.getBoundingClientRect();
    if (!rect || rect.width === 0) return { x: EDITOR_WIDTH / 2, y: EDITOR_HEIGHT / 2 };
    return { x: ((e.clientX - rect.left) / rect.width) * EDITOR_WIDTH, y: ((e.clientY - rect.top) / rect.height) * EDITOR_HEIGHT };
  };

  const placeCity = (pos: { x: number; y: number }) => {
    const res = addCity(setup, newName.trim(), pos);
    onChange(res.setup);
    setSelected(res.key);
    setNewName('');
    setMode('select');
  };

  const clickCity = (key: string) => {
    if (mode === 'connect' && selected && selected !== key) {
      onChange(toggleAdjacency(setup, selected, key));
      return;
    }
    setSelected(key);
  };

  const onBackground = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (mode === 'add') placeCity(toMap(e));
    else if (e.target === svgRef.current) setSelected(null);
  };

  return (
    <div className="map-editor">
      <div className="map-editor-tools" role="toolbar" aria-label="Map tools">
        <button type="button" aria-pressed={mode === 'select'} onClick={() => setMode('select')}>
          Select and move
        </button>
        <label>
          New city name{' '}
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Manchester" />
        </label>
        <button type="button" aria-pressed={mode === 'add'} onClick={() => setMode(mode === 'add' ? 'select' : 'add')}>
          {mode === 'add' ? 'Click on the map to place it' : 'Add city'}
        </button>
        <button type="button" onClick={() => placeCity({ x: EDITOR_WIDTH / 2, y: EDITOR_HEIGHT / 2 })}>
          Add city in the middle
        </button>
        <button
          type="button"
          aria-pressed={mode === 'connect'}
          disabled={!selected}
          onClick={() => setMode(mode === 'connect' ? 'select' : 'connect')}
        >
          {mode === 'connect' ? 'Click cities to connect or disconnect' : 'Connect cities'}
        </button>
      </div>
      <div className="map-editor-body">
        <svg
          ref={svgRef}
          className={`game-map editor mode-${mode}`}
          viewBox={`0 0 ${EDITOR_WIDTH} ${EDITOR_HEIGHT}`}
          role="img"
          aria-label="Map editor"
          onPointerDown={onBackground}
          onPointerMove={(e) => {
            if (!drag.current || mode !== 'select') return;
            drag.current.moved = true;
            onChange(moveCity(setup, drag.current.key, toMap(e)), `move:${drag.current.key}:${drag.current.id}`);
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerLeave={() => {
            drag.current = null;
          }}
        >
          <g className="links">
            {map.adjacencies.map(([a, b]) => {
              const ca = byKey.get(a)?.position;
              const cb = byKey.get(b)?.position;
              if (!ca || !cb) return null;
              return <line key={`${a}-${b}`} x1={ca.x} y1={ca.y} x2={cb.x} y2={cb.y} data-testid={`edge-${a}-${b}`} />;
            })}
          </g>
          {map.cities.map((c) => {
            const p = c.position ?? { x: EDITOR_WIDTH / 2, y: EDITOR_HEIGHT / 2 };
            const home = homeOf(c.key);
            const sect = home?.sect ?? c.sect ?? null;
            const linked = selected !== null && selected !== c.key && isAdjacent(map, selected, c.key);
            return (
              <g
                key={c.key}
                className={`city${selected === c.key ? ' selected' : ''}${linked ? ' linked' : ''}`}
                data-testid={`node-${c.key}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (mode === 'add') return;
                  clickCity(c.key);
                  if (mode === 'select') drag.current = { key: c.key, moved: false, id: ++drags.current };
                }}
              >
                <title>
                  {[
                    `${c.name}: ${sect ? SECT_LABEL[sect] : 'no sect'}`,
                    ...(c.problems ?? []).map((f) => `Problem: ${f.name}`),
                    ...(c.specials ?? []).map((f) => `Special: ${f.name}`),
                  ].join('\n')}
                </title>
                <circle cx={p.x} cy={p.y} r={R} className={`faction-${sect ?? 'none'}`} />
                {c.isPort && (
                  <text x={p.x} y={p.y + 6} className="city-mark">
                    ⚓
                  </text>
                )}
                {(c.problems ?? []).length + (c.specials ?? []).length > 0 && (
                  <text x={p.x + R} y={p.y - R + 6} className="feature-mark" data-testid={`features-${c.key}`}>
                    {`${(c.problems ?? []).length > 0 ? `!${(c.problems ?? []).length}` : ''}${(c.specials ?? []).length > 0 ? ` +${(c.specials ?? []).length}` : ''}`.trim()}
                  </text>
                )}
                <text x={p.x} y={p.y + R + 20} className="city-name">
                  {c.name}
                </text>
              </g>
            );
          })}
        </svg>
        <aside className="map-editor-panel">
          {city ? (
            <CityPanel
              key={city.key}
              setup={setup}
              city={city}
              home={homeOf(city.key)}
              onChange={onChange}
              onRemove={() => {
                onChange(removeCity(setup, city.key));
                setSelected(null);
              }}
            />
          ) : (
            <p>Select a city to edit it, or add a new one.</p>
          )}
          <SeaRegions setup={setup} onChange={onChange} />
          <p className="hint">
            {map.cities.length} cities, {map.adjacencies.length} connections.
          </p>
        </aside>
      </div>
    </div>
  );
}

function CityPanel({
  setup,
  city,
  home,
  onChange,
  onRemove,
}: {
  setup: CampaignSetupConfig;
  city: CityTemplate;
  home: { name: string; sect: Faction } | null;
  onChange: (next: CampaignSetupConfig, merge?: string) => void;
  onRemove: () => void;
}) {
  const field = (f: CityField, label: string) => (
    <label>
      {label}{' '}
      <input
        type="number"
        min={0}
        value={city[f]}
        onChange={(e) => onChange(setCityField(setup, city.key, f, e.target.value === '' ? 0 : Number(e.target.value)), `field:${city.key}:${f}`)}
      />
    </label>
  );
  const neighbours = setup.map.adjacencies
    .flatMap(([a, b]) => (a === city.key ? [b] : b === city.key ? [a] : []))
    .map((k) => setup.map.cities.find((c) => c.key === k)?.name ?? k);
  return (
    <section aria-label={`City ${city.name}`} className="city-panel">
      <h4>{city.name}</h4>
      <label>
        Name <input value={city.name} onChange={(e) => onChange(setCityField(setup, city.key, 'name', e.target.value), `field:${city.key}:name`)} />
      </label>
      <label>
        Sect at start{' '}
        <select
          value={home ? home.sect : (city.sect ?? '')}
          disabled={home !== null}
          onChange={(e) => onChange(setCitySect(setup, city.key, e.target.value === '' ? null : (e.target.value as Faction)))}
        >
          <option value="">No sect</option>
          {FACTIONS.map((f) => (
            <option key={f} value={f}>
              {SECT_LABEL[f]}
            </option>
          ))}
        </select>
      </label>
      {home && <p className="hint">Follows {home.name}, who starts here with the city.</p>}
      <div className="stat-fields">
        {field('stability', 'Stability')}
        {field('masquerade', 'Masquerade')}
        {field('intercept', 'Intercept')}
        {field('bloodFlow', 'Blood flow')}
      </div>
      <fieldset>
        <legend>Port: sea regions</legend>
        {setup.map.seaRegions.length === 0 && <p className="hint">Add a sea region below to make ports.</p>}
        {setup.map.seaRegions.map((r) => (
          <label key={r.key}>
            <input type="checkbox" checked={city.seaRegions.includes(r.key)} onChange={() => onChange(toggleSeaRegion(setup, city.key, r.key))} />{' '}
            {r.name}
          </label>
        ))}
      </fieldset>
      <p>Neighbours: {neighbours.length > 0 ? neighbours.join(', ') : 'none'}</p>
      <Features setup={setup} city={city} kind="problems" onChange={onChange} />
      <Features setup={setup} city={city} kind="specials" onChange={onChange} />
      <button type="button" onClick={onRemove}>
        Remove {city.name}
      </button>
    </section>
  );
}

function Features({
  setup,
  city,
  kind,
  onChange,
}: {
  setup: CampaignSetupConfig;
  city: CityTemplate;
  kind: FeatureKind;
  onChange: (next: CampaignSetupConfig) => void;
}) {
  const library = STARTING_FEATURE_LIBRARY[kind];
  const label = kind === 'problems' ? 'Problems' : 'Specials';
  const one = kind === 'problems' ? 'problem' : 'special';
  const [custom, setCustom] = useState<{ name: string; text: string } | null>(null);
  const list = city[kind] ?? [];
  const add = (f: StartingFeature) => onChange(addFeature(setup, city.key, kind, f));
  return (
    <fieldset>
      <legend>{label}</legend>
      {list.length === 0 && <p className="hint">None.</p>}
      <ul className="feature-list">
        {list.map((f) => (
          <li key={f.key}>
            <strong>{f.name}</strong>: {f.text}{' '}
            <button type="button" aria-label={`Remove ${f.name} from ${city.name}`} onClick={() => onChange(removeFeature(setup, city.key, kind, f.key))}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <label>
        Add {one}{' '}
        <select
          value=""
          aria-label={`Add ${one} to ${city.name}`}
          onChange={(e) => {
            if (e.target.value === '__custom') setCustom({ name: '', text: '' });
            else {
              const f = library.find((x) => x.key === e.target.value);
              if (f) add(f);
            }
          }}
        >
          <option value="">Choose…</option>
          {library.map((f) => (
            <option key={f.key} value={f.key}>
              {f.name}
            </option>
          ))}
          <option value="__custom">Write your own…</option>
        </select>
      </label>
      {custom && (
        <div className="custom-feature">
          <input aria-label={`Name of the new ${one}`} placeholder="Name" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
          <textarea aria-label={`Text of the new ${one}`} placeholder="What it does" value={custom.text} onChange={(e) => setCustom({ ...custom, text: e.target.value })} />
          <button
            type="button"
            disabled={!custom.name.trim()}
            onClick={() => {
              add({ key: custom.name, name: custom.name.trim(), text: custom.text.trim() });
              setCustom(null);
            }}
          >
            Add
          </button>
          <button type="button" onClick={() => setCustom(null)}>
            Cancel
          </button>
        </div>
      )}
    </fieldset>
  );
}

function SeaRegions({ setup, onChange }: { setup: CampaignSetupConfig; onChange: (next: CampaignSetupConfig) => void }) {
  const [name, setName] = useState('');
  return (
    <fieldset>
      <legend>Sea regions</legend>
      <ul className="feature-list">
        {setup.map.seaRegions.map((r) => (
          <li key={r.key}>
            {r.name}{' '}
            <button type="button" aria-label={`Remove sea region ${r.name}`} onClick={() => onChange(removeSeaRegion(setup, r.key))}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <input aria-label="New sea region" placeholder="e.g. North Sea" value={name} onChange={(e) => setName(e.target.value)} />
      <button
        type="button"
        disabled={!name.trim()}
        onClick={() => {
          onChange(addSeaRegion(setup, name));
          setName('');
        }}
      >
        Add sea region
      </button>
    </fieldset>
  );
}
