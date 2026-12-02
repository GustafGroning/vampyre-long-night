/**
 * Chattarna: kanallista med olästa, meddelandevy med skrivfält och "New chat".
 * Samma komponent för spelare (chattfliken) och GM (alla chattar i kampanjen).
 * Ny data hämtas vid ringning (Realtime), när fliken blir synlig och med polling som reserv.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHAT_POLL_CONNECTED_MS,
  CHAT_POLL_FALLBACK_MS,
  type ChatChannelsResponse,
  type ChatDoorbell,
  type ChatMessage,
  type ChatPort,
} from './chatPort';

export const GM_READS_ALL = 'The GM can read all chats, including private ones.';

const KIND_LABEL: Record<string, string> = {
  group: 'Chat',
  gm: 'GM chat',
  ask_gm: 'Just you and the GM',
  combat: 'Combat',
};

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

function time(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function authorLabel(m: ChatMessage): string {
  const name = m.author.kind === 'gm' ? 'GM' : m.author.name;
  return m.mine ? `${name} (you)` : name;
}

export interface ChatPanelProps {
  port: ChatPort;
  campaignId: string;
  doorbell?: ChatDoorbell;
  /** Polling när ingen ringklocka finns (t.ex. lokal server). */
  pollMs?: number;
  /** Antal olästa totalt, för flikens märke. */
  onUnread?: (n: number) => void;
}

export function ChatPanel({ port, campaignId, doorbell, pollMs, onUnread }: ChatPanelProps) {
  const [data, setData] = useState<ChatChannelsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [more, setMore] = useState(false);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  // Senaste värden för återanrop från ringklocka och timer.
  const openRef = useRef<string | null>(null);
  openRef.current = openId;
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const unreadCb = useRef(onUnread);
  unreadCb.current = onUnread;

  const loadChannels = useCallback(async () => {
    try {
      const res = await port.channels();
      setData(res);
      setError(null);
      unreadCb.current?.(res.channels.reduce((n, c) => n + (c.channelId === openRef.current ? 0 : c.unread), 0));
    } catch (e) {
      setError(message(e));
    }
  }, [port]);

  /** Nya meddelanden i den öppna chatten (eller alla, första gången). */
  const loadNewer = useCallback(async () => {
    const id = openRef.current;
    if (!id) return;
    const last = messagesRef.current[messagesRef.current.length - 1];
    try {
      const res = await port.messages(id, last ? { after: last.id } : {});
      if (openRef.current !== id) return;
      if (last) {
        if (res.messages.length > 0) setMessages((old) => [...old, ...res.messages.filter((m) => m.id > (old[old.length - 1]?.id ?? 0))]);
      } else {
        setMessages(res.messages);
        setMore(res.more);
      }
    } catch (e) {
      setError(message(e));
    }
  }, [port]);

  const refresh = useCallback(async () => {
    await loadNewer();
    await loadChannels();
  }, [loadChannels, loadNewer]);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  // Ringklockan.
  useEffect(() => {
    if (!doorbell) return;
    return doorbell.subscribe(
      (p) => {
        if (p.campaignId === campaignId) void refresh();
      },
      setConnected,
    );
  }, [doorbell, campaignId, refresh]);

  // Polling som reserv och när fliken blir synlig igen.
  useEffect(() => {
    const every = pollMs ?? (connected ? CHAT_POLL_CONNECTED_MS : CHAT_POLL_FALLBACK_MS);
    const id = setInterval(() => void refresh(), every);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pollMs, connected, refresh]);

  const open = (channelId: string) => {
    setOpenId(channelId);
    openRef.current = channelId;
    setMessages([]);
    messagesRef.current = [];
    setMore(false);
    setCreating(false);
    void refresh();
  };

  const loadOlder = async () => {
    const id = openId;
    const first = messages[0];
    if (!id || !first) return;
    try {
      const res = await port.messages(id, { before: first.id });
      setMessages((old) => [...res.messages, ...old]);
      setMore(res.more);
    } catch (e) {
      setError(message(e));
    }
  };

  if (!data) {
    return <section className="chat">{error ? <p role="alert">{error}</p> : <p>Loading chats…</p>}</section>;
  }

  const gm = data.me.role === 'gm';
  const current = data.channels.find((c) => c.channelId === openId) ?? null;

  return (
    <section className="chat" aria-label="Chats">
      <div className="chat-list">
        <p className="chat-note" role="note">
          {gm ? 'GM view: you see and can write in every chat in the campaign.' : GM_READS_ALL}
        </p>
        <button
          type="button"
          onClick={() => {
            setCreating(true);
            setOpenId(null);
            setNotice(null);
          }}
        >
          New chat
        </button>
        {error && <p role="alert">{error}</p>}
        <ul aria-label="Chat list">
          {data.channels.map((c) => (
            <li key={c.channelId}>
              <button
                type="button"
                className={c.channelId === openId ? 'chat-item active' : 'chat-item'}
                aria-current={c.channelId === openId ? 'true' : undefined}
                onClick={() => open(c.channelId)}
              >
                <span className="chat-title">{c.title}</span>
                <span className="chat-kind">
                  {KIND_LABEL[c.kind]}
                  {c.closed ? ' (ended)' : ''}
                </span>
                {c.unread > 0 && c.channelId !== openId && (
                  <span className="chat-unread" aria-label={`${c.unread} unread`}>
                    {c.unread}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="chat-main">
        {notice && <p role="status">{notice}</p>}
        {creating ? (
          <NewChatForm
            data={data}
            onCancel={() => setCreating(false)}
            onCreate={async (playerIds, title, combat) => {
              try {
                if (combat) {
                  const ch = await port.openCombat(playerIds, title);
                  await loadChannels();
                  open(ch.channelId);
                  return null;
                }
                const res = await port.create(playerIds, title);
                await loadChannels();
                if (res.ok) {
                  open(res.channel.channelId);
                  return null;
                }
                setNotice('A chat with exactly these players already exists, so it was opened instead.');
                open(res.channelId);
                return null;
              } catch (e) {
                return message(e);
              }
            }}
          />
        ) : current ? (
          <ChannelView
            key={current.channelId}
            channel={current}
            gm={gm}
            messages={messages}
            more={more}
            onOlder={loadOlder}
            onSend={async (body) => {
              const m = await port.send(current.channelId, body);
              setMessages((old) => (old.some((x) => x.id === m.id) ? old : [...old, m]));
              void loadChannels();
            }}
            onEnd={async () => {
              await port.endCombat(current.channelId);
              await loadChannels();
            }}
          />
        ) : (
          <p className="chat-empty">Choose a chat, or start a new one.</p>
        )}
      </div>
    </section>
  );
}

function ChannelView({
  channel,
  gm,
  messages,
  more,
  onOlder,
  onSend,
  onEnd,
}: {
  channel: ChatChannelsResponse['channels'][number];
  gm: boolean;
  messages: ChatMessage[];
  more: boolean;
  onOlder: () => void;
  onSend: (body: string) => Promise<void>;
  onEnd: () => Promise<void>;
}) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);

  const send = async () => {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      await onSend(body);
      setDraft('');
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="chat-channel">
      <header>
        <h2>{channel.title}</h2>
        <p className="chat-members">
          {channel.kind === 'ask_gm' && !gm
            ? 'Only you and the GM'
            : `${KIND_LABEL[channel.kind]}: ${channel.members.map((m) => m.name).join(', ')} and the GM`}
        </p>
        {gm && channel.kind === 'combat' && !channel.closed && (
          <button type="button" onClick={() => void onEnd().catch((e: unknown) => setError(message(e)))}>
            End combat chat
          </button>
        )}
      </header>
      <ol className="chat-messages" aria-label="Messages">
        {more && (
          <li>
            <button type="button" className="link-button" onClick={onOlder}>
              Show older messages
            </button>
          </li>
        )}
        {messages.length === 0 && <li className="chat-empty">No messages yet.</li>}
        {messages.map((m) => (
          <li key={m.id} className={m.mine ? 'chat-message mine' : 'chat-message'}>
            <span className="chat-author">{authorLabel(m)}</span> <time dateTime={new Date(m.at).toISOString()}>{time(m.at)}</time>
            <p>{m.body}</p>
          </li>
        ))}
      </ol>
      <div ref={end} />
      {error && <p role="alert">{error}</p>}
      {channel.canWrite ? (
        <form
          className="chat-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            aria-label="Message"
            value={draft}
            maxLength={4000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button type="submit" disabled={busy || draft.trim().length === 0}>
            Send
          </button>
        </form>
      ) : (
        <p className="chat-note">This chat has ended. You can read it, but nobody can write in it.</p>
      )}
    </div>
  );
}

function NewChatForm({
  data,
  onCancel,
  onCreate,
}: {
  data: ChatChannelsResponse;
  onCancel: () => void;
  /** Returnerar ett fel att visa, eller null. */
  onCreate: (playerIds: string[], title: string | undefined, combat: boolean) => Promise<string | null>;
}) {
  const gm = data.me.role === 'gm';
  const others = data.players.filter((p) => p.playerId !== data.me.playerId);
  const [chosen, setChosen] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [combat, setCombat] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const enough = chosen.length >= 1;
  return (
    <form
      className="chat-new"
      aria-label="New chat"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!enough) return;
        setBusy(true);
        setError(await onCreate(chosen, title.trim() || undefined, combat));
        setBusy(false);
      }}
    >
      <h2>New chat</h2>
      <fieldset>
        <legend>{gm ? 'Players in the chat' : 'Who do you want to talk to? (you are always included)'}</legend>
        <button
          type="button"
          className="link-button"
          onClick={() => setChosen(chosen.length === others.length ? [] : others.map((p) => p.playerId))}
        >
          {chosen.length === others.length ? 'Clear' : 'Choose everyone'}
        </button>
        {others.map((p) => (
          <label key={p.playerId}>
            <input
              type="checkbox"
              checked={chosen.includes(p.playerId)}
              onChange={(e) =>
                setChosen(e.target.checked ? [...chosen, p.playerId] : chosen.filter((id) => id !== p.playerId))
              }
            />
            {p.name}
          </label>
        ))}
      </fieldset>
      <label>
        Name (optional)
        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      </label>
      {gm && (
        <label>
          <input type="checkbox" checked={combat} onChange={(e) => setCombat(e.target.checked)} />
          Combat chat (always created, even if these players already have a chat; you end it when the combat is over)
        </label>
      )}
      <p className="chat-note">{GM_READS_ALL}</p>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={!enough || busy}>
        Create chat
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}
