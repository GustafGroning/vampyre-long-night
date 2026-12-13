/**
 * Ändringar i GM:s uppsättning (CampaignSetupConfig) som rena funktioner, så att
 * kartredigeraren och testerna delar samma logik. Inget här pratar med servern.
 */
import {
  BLANK_MAP,
  BRITISH_ISLES_MAP,
  TEST_MAP,
  cityKeyFromName,
  type CampaignSetupConfig,
  type CityTemplate,
  type Faction,
  type MapTemplate,
  type StartingFeature,
} from '@vampyre/engine';
import { MAP_HEIGHT, MAP_WIDTH } from '../screen/mapModel';

export type BaseMapKey = 'british_isles' | 'test' | 'blank';

export const BASE_MAPS: Record<BaseMapKey, { label: string; map: MapTemplate }> = {
  british_isles: { label: 'The British Isles', map: BRITISH_ISLES_MAP },
  test: { label: 'Test map (5 cities)', map: TEST_MAP },
  blank: { label: 'Blank map', map: BLANK_MAP },
};

/** Kartredigerarens koordinater: samma yta som kartvyn. */
export const EDITOR_WIDTH = MAP_WIDTH;
export const EDITOR_HEIGHT = MAP_HEIGHT;

/**
 * Lägger mallens positioner i redigerarens yta (samma skalning som kartvyn), så
 * att GM ser städerna där spelarna kommer att se dem. Städer utan position läggs i en ring.
 */
export function fitMap(map: MapTemplate): MapTemplate {
  const placed = map.cities.filter((c) => c.position);
  const margin = 60;
  if (placed.length === 0) {
    return {
      ...map,
      cities: map.cities.map((c, i) => {
        const a = (2 * Math.PI * i) / Math.max(1, map.cities.length) - Math.PI / 2;
        return { ...c, position: { x: Math.round(EDITOR_WIDTH / 2 + Math.cos(a) * 300), y: Math.round(EDITOR_HEIGHT / 2 + Math.sin(a) * 220) } };
      }),
    };
  }
  const xs = placed.map((c) => c.position!.x);
  const ys = placed.map((c) => c.position!.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - minX);
  const h = Math.max(1, Math.max(...ys) - minY);
  const scale = Math.min((EDITOR_WIDTH - 2 * margin) / w, (EDITOR_HEIGHT - 2 * margin) / h);
  const offX = (EDITOR_WIDTH - w * scale) / 2;
  const offY = (EDITOR_HEIGHT - h * scale) / 2;
  return {
    ...map,
    cities: map.cities.map((c) => ({
      ...c,
      position: c.position
        ? { x: Math.round(offX + (c.position.x - minX) * scale), y: Math.round(offY + (c.position.y - minY) * scale) }
        : { x: EDITOR_WIDTH / 2, y: EDITOR_HEIGHT / 2 },
    })),
  };
}

export function newSetup(base: BaseMapKey): CampaignSetupConfig {
  const map = BASE_MAPS[base].map;
  return { map: fitMap({ ...map, key: base === 'blank' ? 'custom' : map.key }), placements: {}, artifacts: {} };
}

const withMap = (setup: CampaignSetupConfig, map: MapTemplate): CampaignSetupConfig => ({ ...setup, map });

const updateCity = (setup: CampaignSetupConfig, key: string, change: (c: CityTemplate) => CityTemplate): CampaignSetupConfig =>
  withMap(setup, { ...setup.map, cities: setup.map.cities.map((c) => (c.key === key ? change(c) : c)) });

/** Ny stad med standardvärden (prototypens defaults: stability 3, MS 3, intercept 1, blood flow 100). */
export function addCity(setup: CampaignSetupConfig, name: string, position: { x: number; y: number }): { setup: CampaignSetupConfig; key: string } {
  const key = cityKeyFromName(name || 'city', setup.map.cities.map((c) => c.key));
  const city: CityTemplate = {
    key,
    name: name || 'New city',
    isPort: false,
    seaRegions: [],
    stability: 3,
    masquerade: 3,
    intercept: 1,
    bloodFlow: 100,
    position: { x: Math.round(position.x), y: Math.round(position.y) },
  };
  return { setup: withMap(setup, { ...setup.map, cities: [...setup.map.cities, city] }), key };
}

/** Tar bort staden, dess grannskap och placeringar i den. */
export function removeCity(setup: CampaignSetupConfig, key: string): CampaignSetupConfig {
  return {
    ...setup,
    map: {
      ...setup.map,
      cities: setup.map.cities.filter((c) => c.key !== key),
      adjacencies: setup.map.adjacencies.filter(([a, b]) => a !== key && b !== key),
    },
    placements: Object.fromEntries(Object.entries(setup.placements).filter(([, c]) => c !== key)),
  };
}

export function moveCity(setup: CampaignSetupConfig, key: string, position: { x: number; y: number }): CampaignSetupConfig {
  const x = Math.round(Math.min(EDITOR_WIDTH, Math.max(0, position.x)));
  const y = Math.round(Math.min(EDITOR_HEIGHT, Math.max(0, position.y)));
  return updateCity(setup, key, (c) => ({ ...c, position: { x, y } }));
}

export function isAdjacent(map: MapTemplate, a: string, b: string): boolean {
  return map.adjacencies.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

/** Lägger till eller tar bort grannskapet mellan två städer. */
export function toggleAdjacency(setup: CampaignSetupConfig, a: string, b: string): CampaignSetupConfig {
  if (a === b) return setup;
  const adjacencies = isAdjacent(setup.map, a, b)
    ? setup.map.adjacencies.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)))
    : [...setup.map.adjacencies, [a, b] as const];
  return withMap(setup, { ...setup.map, adjacencies });
}

export type CityField = 'name' | 'stability' | 'masquerade' | 'intercept' | 'bloodFlow';

export function setCityField(setup: CampaignSetupConfig, key: string, field: CityField, value: string | number): CampaignSetupConfig {
  return updateCity(setup, key, (c) => ({ ...c, [field]: value }));
}

export function setCitySect(setup: CampaignSetupConfig, key: string, sect: Faction | null): CampaignSetupConfig {
  return updateCity(setup, key, (c) => {
    const { sect: _old, ...rest } = c;
    return sect === null ? rest : { ...rest, sect };
  });
}

/** Hamn ⇔ minst en havsregion: en stad blir hamn när den får en region. */
export function toggleSeaRegion(setup: CampaignSetupConfig, key: string, region: string): CampaignSetupConfig {
  return updateCity(setup, key, (c) => {
    const seaRegions = c.seaRegions.includes(region) ? c.seaRegions.filter((r) => r !== region) : [...c.seaRegions, region];
    return { ...c, seaRegions, isPort: seaRegions.length > 0 };
  });
}

export function addSeaRegion(setup: CampaignSetupConfig, name: string): CampaignSetupConfig {
  const trimmed = name.trim();
  if (!trimmed) return setup;
  const key = cityKeyFromName(trimmed, setup.map.seaRegions.map((r) => r.key));
  return withMap(setup, { ...setup.map, seaRegions: [...setup.map.seaRegions, { key, name: trimmed }] });
}

export function removeSeaRegion(setup: CampaignSetupConfig, key: string): CampaignSetupConfig {
  return withMap(setup, {
    ...setup.map,
    seaRegions: setup.map.seaRegions.filter((r) => r.key !== key),
    cities: setup.map.cities.map((c) => {
      const seaRegions = c.seaRegions.filter((r) => r !== key);
      return { ...c, seaRegions, isPort: seaRegions.length > 0 };
    }),
  });
}

export type FeatureKind = 'problems' | 'specials';

/** Lägger till ett problem eller en special; samma nyckel två gånger i en stad blir `_2`. */
export function addFeature(setup: CampaignSetupConfig, cityKey: string, kind: FeatureKind, feature: StartingFeature): CampaignSetupConfig {
  return updateCity(setup, cityKey, (c) => {
    const all = [...(c.problems ?? []), ...(c.specials ?? [])].map((f) => f.key);
    const key = cityKeyFromName(feature.key, all);
    return { ...c, [kind]: [...(c[kind] ?? []), { ...feature, key }] };
  });
}

export function removeFeature(setup: CampaignSetupConfig, cityKey: string, kind: FeatureKind, featureKey: string): CampaignSetupConfig {
  return updateCity(setup, cityKey, (c) => ({ ...c, [kind]: (c[kind] ?? []).filter((f) => f.key !== featureKey) }));
}

export function setPlacement(setup: CampaignSetupConfig, userId: string, cityKey: string | null): CampaignSetupConfig {
  const { [userId]: _old, ...rest } = setup.placements;
  return { ...setup, placements: cityKey === null ? rest : { ...rest, [userId]: cityKey } };
}

/** `null` = slumpas vid start (K9); en lista = GM:s val (K15). */
export function setArtifacts(setup: CampaignSetupConfig, userId: string, keys: CampaignSetupConfig['artifacts'][string] | null): CampaignSetupConfig {
  const { [userId]: _old, ...rest } = setup.artifacts;
  return { ...setup, artifacts: keys === null ? rest : { ...rest, [userId]: keys } };
}

/** En ny slumpseed från webbläsaren; motorn gör resten deterministiskt. */
export function freshSeed(): string {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => n.toString(16)).join('');
}

// ---------------------------------------------------------------------------
// Ångra/gör om (P30)

/** Utkastets historik. `merge` = nyckeln för den senaste ändringen; samma nyckel i följd blir ett steg. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  merge: string | null;
}

export const HISTORY_LIMIT = 100;

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [], merge: null };
}

/**
 * Ny version av utkastet. Med samma `merge` som förra ändringen (ett pågående drag,
 * skrivning i samma fält) ersätts nuvarande version i stället för att ett nytt steg läggs till.
 */
export function record<T>(h: History<T>, next: T, merge?: string): History<T> {
  if (next === h.present) return h;
  if (merge && merge === h.merge) return { ...h, present: next, future: [] };
  const past = [...h.past, h.present].slice(-HISTORY_LIMIT);
  return { past, present: next, future: [], merge: merge ?? null };
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], merge: null };
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1), merge: null };
}

// ---------------------------------------------------------------------------
// Kartor från andra kampanjer och kartfiler (P31)

/** Ny karta i utkastet: startstäderna gäller den gamla kartan och rensas; artefakterna ligger kvar. */
export function replaceMap(setup: CampaignSetupConfig, map: MapTemplate): CampaignSetupConfig {
  return { ...setup, map, placements: {} };
}

/** Kartfilen som GM laddar ner: bara kartan, inga spelare. */
export function mapFileContent(map: MapTemplate): string {
  return JSON.stringify({ format: MAP_FILE_FORMAT, map }, null, 2);
}

export function mapFileName(map: MapTemplate): string {
  const base = cityKeyFromName(map.name || 'map', []) || 'map';
  return `${base}.map.json`;
}

export const MAP_FILE_FORMAT = 'vampyre-map-1';

/** Samma tak som servern (P27); servern kontrollerar igen när uppsättningen sparas. */
const FILE_MAX_CITIES = 100;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/**
 * Läser en kartfil (formatet ovan, eller en bar `MapTemplate`). Kontrollerar formen
 * så långt att redigeraren kan visa kartan; ett fel ges som text för GM.
 */
export function parseMapFile(text: string): { ok: true; map: MapTemplate } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not a map file (not JSON).' };
  }
  const m = isObj(raw) && isObj(raw.map) ? raw.map : raw;
  if (!isObj(m) || !Array.isArray(m.cities) || !Array.isArray(m.adjacencies)) {
    return { ok: false, error: 'The file is not a map file (no cities or connections).' };
  }
  if (m.cities.length > FILE_MAX_CITIES) return { ok: false, error: `The map has more than ${FILE_MAX_CITIES} cities.` };
  const seaRegions = Array.isArray(m.seaRegions) ? m.seaRegions : [];
  if (!seaRegions.every((r) => isObj(r) && isStr(r.key) && isStr(r.name))) return { ok: false, error: 'A sea region is broken.' };
  const keys = new Set<string>();
  for (const [i, c] of m.cities.entries()) {
    const ok =
      isObj(c) &&
      isStr(c.key) &&
      c.key !== '' &&
      isStr(c.name) &&
      Array.isArray(c.seaRegions) &&
      c.seaRegions.every(isStr) &&
      isNum(c.stability) &&
      isNum(c.masquerade) &&
      isNum(c.intercept) &&
      isNum(c.bloodFlow) &&
      (c.position === undefined || (isObj(c.position) && isNum(c.position.x) && isNum(c.position.y)));
    if (!ok) return { ok: false, error: `City number ${i + 1} is broken.` };
    if (keys.has(c.key as string)) return { ok: false, error: `Two cities have the key ${c.key as string}.` };
    keys.add(c.key as string);
  }
  for (const p of m.adjacencies) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every((k) => isStr(k) && keys.has(k))) {
      return { ok: false, error: 'A connection names a city that is not on the map.' };
    }
  }
  const map = {
    ...m,
    key: isStr(m.key) && m.key ? m.key : 'custom',
    name: isStr(m.name) ? m.name : 'Custom map',
    provisional: m.provisional === true,
    seaRegions,
  } as unknown as MapTemplate;
  return { ok: true, map: map.cities.some((c) => !c.position) ? fitMap(map) : map };
}
