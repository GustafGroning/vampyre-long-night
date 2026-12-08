/**
 * GM-vyn för en kampanj som har startat (docs/ui/gm-view-plan.md). Läser bara
 * serverns GM-svar; ingen motor körs i klienten här. Ingen design, bara flödet.
 */
import { useCallback, useEffect, useState } from 'react';
import type { GmInterrupt, GmOverviewResponse } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { CombatsTab } from './CombatsTab';
import { GmSocietyTab } from './GmSocietyTab';
import { HistoryTab } from './HistoryTab';
import { PlayersTab } from './PlayersTab';
import { RoundTab } from './RoundTab';
import { STATUS_LABEL, message } from './format';

export const GM_TABS = [
  { id: 'round', label: 'Round' },
  { id: 'history', label: 'History' },
  { id: 'players', label: 'Players and cities' },
  { id: 'society', label: 'Vampiric Society' },
  { id: 'combats', label: 'Combats' },
] as const;
type GmTab = (typeof GM_TABS)[number]['id'];

function Combats({ api, overview }: { api: ApiClient; overview: GmOverviewResponse }) {
  const [interrupts, setInterrupts] = useState<GmInterrupt[]>([]);
  useEffect(() => {
    if (overview.phase !== 'submission') return;
    api
      .call({ op: 'gm_preview', campaignId: overview.campaignId })
      .then((p) => setInterrupts(p.interrupts))
      .catch(() => setInterrupts([]));
  }, [api, overview.campaignId, overview.phase, overview.round]);
  return <CombatsTab combats={overview.combats} interrupts={interrupts} />;
}

export function GmScreen({ api, campaignId, name }: { api: ApiClient; campaignId: string; name: string }) {
  const [overview, setOverview] = useState<GmOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GmTab>('round');

  const load = useCallback(async () => {
    try {
      setOverview(await api.call({ op: 'gm_overview', campaignId }));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, [api, campaignId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (error && !overview) return <p role="alert">{error}</p>;
  if (!overview) return <p>Loading…</p>;
  return (
    <main className="gm-screen">
      <header className="gm-header">
        <h2>
          {name}: GM view
        </h2>
        <span>
          Round {overview.round} of {overview.maxRounds} · {STATUS_LABEL[overview.window.status]}
        </span>
        <button type="button" onClick={() => void load()}>
          Refresh
        </button>
      </header>
      <nav className="gm-tabs" aria-label="GM tabs">
        {GM_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={t.id === tab ? 'gm-tab active' : 'gm-tab'}
            aria-current={t.id === tab ? 'page' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {tab === 'round' && <RoundTab api={api} overview={overview} onChanged={load} />}
      {tab === 'history' && <HistoryTab key={overview.round} api={api} campaignId={campaignId} currentRound={overview.round} />}
      {tab === 'players' && <PlayersTab api={api} overview={overview} onChanged={load} />}
      {tab === 'society' && <GmSocietyTab key={`${overview.round}:${overview.window.status}`} api={api} campaignId={campaignId} />}
      {tab === 'combats' && <Combats api={api} overview={overview} />}
    </main>
  );
}
