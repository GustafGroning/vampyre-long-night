/**
 * GM:s rättelser av ronden innan den godkänns (G4): blood, VP, plats, stadsvärden
 * och controller. Läggs på resultatet; spelaren ser sin rättelse och anteckningen.
 */
import { useState } from 'react';
import type { GmAdjustment, GmCitySummary, GmPlayerSummary } from '@vampyre/engine';
import { prettyKey, signed } from './format';

type Kind = GmAdjustment['kind'];

const KIND_LABEL: Record<Kind, string> = {
  blood: 'Blood',
  vp: 'VP',
  location: 'Move vampire',
  city_stat: 'City stat',
  city_controller: 'City controller',
};

const STATS = ['stability', 'masquerade', 'intercept', 'bloodFlow'] as const;

export function describeAdjustment(a: GmAdjustment, players: GmPlayerSummary[], cities: GmCitySummary[]): string {
  const p = (id: string | null) => (id === null ? 'nobody' : (players.find((x) => x.playerId === id)?.name ?? id));
  const c = (id: string) => cities.find((x) => x.cityId === id)?.name ?? id;
  const note = a.note ? ` (“${a.note}”)` : '';
  switch (a.kind) {
    case 'blood':
      return `${p(a.playerId)}: ${signed(a.amount)} blood${note}`;
    case 'vp':
      return `${p(a.playerId)}: ${signed(a.amount)} VP${note}`;
    case 'location':
      return `${p(a.playerId)} moves to ${c(a.cityId)}${note}`;
    case 'city_stat':
      return `${c(a.cityId)}: ${prettyKey(a.stat)} set to ${a.value}${note}`;
    case 'city_controller':
      return `${c(a.cityId)}: controller set to ${p(a.playerId)}${note}`;
  }
}

export function CorrectionForm({
  players,
  cities,
  onAdd,
}: {
  players: GmPlayerSummary[];
  cities: GmCitySummary[];
  onAdd: (a: GmAdjustment) => void;
}) {
  const [kind, setKind] = useState<Kind>('blood');
  const [playerId, setPlayerId] = useState(players[0]?.playerId ?? '');
  const [cityId, setCityId] = useState(cities[0]?.cityId ?? '');
  const [stat, setStat] = useState<(typeof STATS)[number]>('stability');
  const [amount, setAmount] = useState('0');
  const [note, setNote] = useState('');
  const n = Number(amount);
  const forPlayer = kind === 'blood' || kind === 'vp' || kind === 'location';
  const forCity = kind === 'location' || kind === 'city_stat' || kind === 'city_controller';
  const numeric = kind === 'blood' || kind === 'vp' || kind === 'city_stat';
  const valid = !numeric || (amount.trim() !== '' && Number.isInteger(n) && (kind === 'city_stat' || n !== 0));

  const build = (): GmAdjustment => {
    switch (kind) {
      case 'blood':
      case 'vp':
        return { kind, playerId, amount: n, note };
      case 'location':
        return { kind, playerId, cityId, note };
      case 'city_stat':
        return { kind, cityId, stat, value: n, note };
      case 'city_controller':
        return { kind, cityId, playerId: playerId === '' ? null : playerId, note };
    }
  };

  return (
    <form
      className="gm-correction-form"
      aria-label="Add a correction"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onAdd(build());
        setNote('');
        setAmount('0');
      }}
    >
      <label>
        Correction
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {(forPlayer || kind === 'city_controller') && (
        <label>
          Vampire
          <select value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
            {kind === 'city_controller' && <option value="">Nobody (uncontrolled)</option>}
            {players.map((p) => (
              <option key={p.playerId} value={p.playerId}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {forCity && (
        <label>
          City
          <select value={cityId} onChange={(e) => setCityId(e.target.value)}>
            {cities.map((c) => (
              <option key={c.cityId} value={c.cityId}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === 'city_stat' && (
        <label>
          Stat
          <select value={stat} onChange={(e) => setStat(e.target.value as (typeof STATS)[number])}>
            {STATS.map((s) => (
              <option key={s} value={s}>
                {prettyKey(s)}
              </option>
            ))}
          </select>
        </label>
      )}
      {numeric && (
        <label>
          {kind === 'city_stat' ? 'New value' : 'Change (+/−)'}
          <input type="number" step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
      )}
      <label>
        Note to the player
        <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" disabled={!valid}>
        Add correction
      </button>
    </form>
  );
}
