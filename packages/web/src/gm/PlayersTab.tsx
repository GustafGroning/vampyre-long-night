/**
 * Vampyrerna med sann identitet och vem som spelar dem; sparka (G11) och ge en
 * vampyr till en annan användare. Städerna med controller och värden.
 */
import { useState } from 'react';
import type { GmOverviewResponse, GmPlayerRow } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { message, prettyKey, titleText } from './format';

function SeatForm({ api, campaignId, player, onDone }: { api: ApiClient; campaignId: string; player: GmPlayerRow; onDone: () => Promise<void> }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="gm-inline-form"
      aria-label={`Give ${player.name} to a player`}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api.call({ op: 'gm_assign', campaignId, email: email.trim(), role: 'player', playerId: player.playerId });
          setEmail('');
          setError(null);
          await onDone();
        } catch (err) {
          setError(message(err));
        }
      }}
    >
      <input type="email" placeholder="player@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required aria-label="Email" />
      <button type="submit">Give to player</button>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}

function KickButton({ api, campaignId, userId, who, onDone }: { api: ApiClient; campaignId: string; userId: string; who: string; onDone: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!confirm) {
    return (
      <button type="button" onClick={() => setConfirm(true)}>
        Kick
      </button>
    );
  }
  return (
    <span className="gm-confirm">
      Kick {who} from the campaign?{' '}
      <button
        type="button"
        className="gm-danger"
        onClick={async () => {
          try {
            await api.call({ op: 'gm_kick', campaignId, userId });
            await onDone();
          } catch (e) {
            setError(message(e));
          }
        }}
      >
        Yes, kick
      </button>{' '}
      <button type="button" onClick={() => setConfirm(false)}>
        Cancel
      </button>
      {error && <span role="alert">{error}</span>}
    </span>
  );
}

export function PlayersTab({ api, overview, onChanged }: { api: ApiClient; overview: GmOverviewResponse; onChanged: () => Promise<void> }) {
  const others = overview.members.filter((m) => m.role !== 'gm' && !m.playerId);
  return (
    <div className="gm-players">
      <section className="gm-card" aria-label="Vampires">
        <h3>Vampires</h3>
        <p className="gm-muted">
          Kicking a player removes their access. Their vampire stays in the game and does nothing until you give it to
          someone else.
        </p>
        <table className="gm-table">
          <thead>
            <tr>
              <th>Vampire</th>
              <th>Clan / sect / title</th>
              <th>Status</th>
              <th>Location</th>
              <th>Blood</th>
              <th>VP</th>
              <th>Minions</th>
              <th>Artifacts</th>
              <th>Controls</th>
              <th>Played by</th>
            </tr>
          </thead>
          <tbody>
            {overview.players.map((p) => (
              <tr key={p.playerId}>
                <td>{p.name}</td>
                <td>
                  {prettyKey(p.clan)} / {prettyKey(p.faction)} / {titleText(p.title, p.disguise)}
                </td>
                <td>{prettyKey(p.status)}</td>
                <td>{p.locationName ?? '—'}</td>
                <td>{p.blood}</td>
                <td>{p.vp}</td>
                <td>{p.minions.map((m) => `${m.name} (${prettyKey(m.type)} ${m.level}, ${m.location})`).join(', ') || '—'}</td>
                <td>{p.artifacts.join(', ') || '—'}</td>
                <td>{p.controls.join(', ') || '—'}</td>
                <td>
                  {p.member ? (
                    <>
                      {p.member.displayName ?? p.member.email ?? p.member.userId}{' '}
                      <KickButton
                        api={api}
                        campaignId={overview.campaignId}
                        userId={p.member.userId}
                        who={p.member.email ?? p.name}
                        onDone={onChanged}
                      />
                    </>
                  ) : (
                    <>
                      <em>Nobody</em>
                      <SeatForm api={api} campaignId={overview.campaignId} player={p} onDone={onChanged} />
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {others.length > 0 && (
        <section className="gm-card" aria-label="Members without a vampire">
          <h3>Members without a vampire</h3>
          <ul>
            {others.map((m) => (
              <li key={m.userId}>
                {m.email ?? m.userId}{' '}
                <KickButton api={api} campaignId={overview.campaignId} userId={m.userId} who={m.email ?? m.userId} onDone={onChanged} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="gm-card" aria-label="Cities">
        <h3>Cities</h3>
        <table className="gm-table">
          <thead>
            <tr>
              <th>City</th>
              <th>Controller</th>
              <th>Contested by</th>
              <th>Stability</th>
              <th>Masquerade</th>
              <th>Intercept</th>
              <th>Blood flow</th>
              <th>Problems</th>
              <th>Specials</th>
              <th>Sabbat base</th>
            </tr>
          </thead>
          <tbody>
            {overview.cities.map((c) => (
              <tr key={c.cityId}>
                <td>{c.name}</td>
                <td>{c.controller ?? '—'}</td>
                <td>{c.contested.join(', ') || '—'}</td>
                <td>{c.stability}</td>
                <td>{c.masquerade}</td>
                <td>{c.intercept}</td>
                <td>{c.bloodFlow}</td>
                <td>{c.problems.join(', ') || '—'}</td>
                <td>{c.specials.join(', ') || '—'}</td>
                <td>{c.sabbatBase ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
