import { useCallback, useMemo, useState } from 'react';
import { ActionPanel } from './components/ActionPanel';
import { ArtifactsTab } from './components/ArtifactsTab';
import { CitiesTab } from './components/CitiesTab';
import { GameMap } from './components/GameMap';
import { ResourceBar } from './components/ResourceBar';
import { SocietyTab } from './components/SocietyTab';
import { TABS, TabMenu, type TabId } from './components/TabMenu';
import { VampirePanel } from './components/VampirePanel';
import type { DraftAnalysis, PlayerScreenPort, VoteInfo } from './screen/model';

export function App({ port }: { port: PlayerScreenPort }) {
  const data = useMemo(() => port.load(), [port]);
  const [tab, setTab] = useState<TabId>('map');
  const tabLabel = TABS.find((t) => t.id === tab)?.label ?? '';
  // Rösterna i Vampiric Society hör till listan: fliken ändrar dem, actionpanelen skickar dem.
  const [votes, setVotes] = useState<Record<string, number>>(() => port.initialExtras().votes ?? {});
  const [status, setStatus] = useState<{ votes: VoteInfo; locked: boolean }>({
    votes: { available: data.resources.votes, used: 0, open: data.society.current !== null },
    locked: port.isLocked(),
  });
  const onStatus = useCallback(
    ({ analysis, locked }: { analysis: DraftAnalysis; locked: boolean }) => setStatus({ votes: analysis.votes, locked }),
    [],
  );

  return (
    <div className="main-screen">
      <header className="top-bar">
        <ResourceBar resources={data.resources} />
      </header>
      <main className="main-area">
        {tab === 'map' ? (
          <GameMap map={data.map} round={data.round} cities={data.cities} />
        ) : tab === 'artifacts' ? (
          <ArtifactsTab artifacts={data.artifacts} />
        ) : tab === 'cities' ? (
          <CitiesTab cities={data.cities} />
        ) : tab === 'society' ? (
          <SocietyTab
            society={data.society}
            votes={votes}
            onVotesChange={setVotes}
            voteInfo={status.votes}
            locked={status.locked}
          />
        ) : (
          <div className="placeholder">
            <h2>{tabLabel}</h2>
            <p>This tab is not built yet.</p>
          </div>
        )}
      </main>
      <aside className="side-panel">
        <TabMenu active={tab} onSelect={setTab} />
        <VampirePanel vampire={data.vampire} />
        <ActionPanel port={port} round={data.round.round} votes={votes} onStatus={onStatus} />
      </aside>
    </div>
  );
}
