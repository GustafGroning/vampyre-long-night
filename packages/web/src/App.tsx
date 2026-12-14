import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ActionPanel } from './components/ActionPanel';
import { ArtifactsTab } from './components/ArtifactsTab';
import { CitiesTab } from './components/CitiesTab';
import { GameMap } from './components/GameMap';
import { ResourceBar } from './components/ResourceBar';
import { SocietyTab } from './components/SocietyTab';
import { TABS, TabMenu, type TabId } from './components/TabMenu';
import { VampirePanel } from './components/VampirePanel';
import type { DraftAnalysis, PlayerScreenPort, VoteInfo } from './screen/model';
import { ChatPanel, type ChatPanelProps } from './chat/ChatPanel';

/** Chattarna finns bara mot en server (inte i demoläget). */
export type ChatSetup = Omit<ChatPanelProps, 'onUnread'>;

/** `roundBanner`: rondraden (deadline) i spelläget; demoläget har ingen klocka. */
export function App({ port, chat, roundBanner }: { port: PlayerScreenPort; chat?: ChatSetup; roundBanner?: ReactNode }) {
  const data = useMemo(() => port.load(), [port]);
  const [tab, setTab] = useState<TabId>('map');
  const [unread, setUnread] = useState(0);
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
        {roundBanner}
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
        ) : tab === 'chat' && !chat ? (
          <div className="placeholder">
            <h2>Chat</h2>
            <p>Chats work in a server game, not in demo mode.</p>
          </div>
        ) : tab === 'chat' ? null : (
          <div className="placeholder">
            <h2>{tabLabel}</h2>
            <p>This tab is not built yet.</p>
          </div>
        )}
        {/* Alltid monterad, så att olästa och ringklockan fungerar på andra flikar. */}
        {chat && (
          <div hidden={tab !== 'chat'} className="chat-tab">
            <ChatPanel {...chat} onUnread={setUnread} />
          </div>
        )}
      </main>
      <aside className="side-panel">
        <TabMenu active={tab} onSelect={setTab} badges={{ chat: unread }} />
        <VampirePanel vampire={data.vampire} />
        <ActionPanel port={port} round={data.round.round} votes={votes} onStatus={onStatus} />
      </aside>
    </div>
  );
}
