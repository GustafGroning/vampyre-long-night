/**
 * Spelläget: inloggning (eller nytt konto) → startsida → kampanj.
 * Startsidan visar kampanjerna man hör till och kontots vampyrer (P18).
 * Ingen design här heller; bara flödet.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CampaignSummary, RoundStatus, StatusResponse } from '@vampyre/server/api';
import { App, type ChatSetup } from './App';
import { ChatPanel } from './chat/ChatPanel';
import { createChatPort } from './chat/chatPort';
import { CampaignLobby } from './characters/CampaignLobby';
import { GmCampaignSetup } from './gm-setup/GmCampaignSetup';
import { CharacterList } from './characters/CharacterList';
import { GmScreen } from './gm/GmScreen';
import { JoinInvite, NewCampaignForm } from './home/CampaignEntry';
import { pendingInvite } from './server/invite';
import { ApiClientError, type ApiClient } from './server/apiClient';
import type { AuthClient, AuthUser } from './server/auth';
import { loadServerScreen, type LoadedScreen } from './server/serverPort';
import { useRoundWatcher } from './server/useRoundWatcher';
import { RoundBanner, useNow } from './round/RoundBanner';
import { campaignLine } from './round/roundText';
import { ChangePassword } from './account/ChangePassword';

/**
 * Öppen kampanj i den här fliken. sessionStorage: en omladdning stannar i
 * kampanjen, men en ny inloggning eller flik börjar på startsidan.
 */
const OPEN_CAMPAIGN = 'vampyre-open-campaign';

/** Öppen kampanj: som spelare eller i GM-vyn (G1). */
interface Opened {
  campaignId: string;
  as: 'player' | 'gm';
}

function openedCampaign(): Opened | null {
  try {
    const v = sessionStorage.getItem(OPEN_CAMPAIGN);
    if (!v) return null;
    // Äldre värde: bara kampanj-id (spelare).
    if (!v.startsWith('{')) return { campaignId: v, as: 'player' };
    const o = JSON.parse(v) as Partial<Opened>;
    return typeof o.campaignId === 'string' ? { campaignId: o.campaignId, as: o.as === 'gm' ? 'gm' : 'player' } : null;
  } catch {
    return null;
  }
}

function rememberOpen(o: Opened | null): void {
  try {
    if (o) sessionStorage.setItem(OPEN_CAMPAIGN, JSON.stringify(o));
    else sessionStorage.removeItem(OPEN_CAMPAIGN);
  } catch {
    // Bara en bekvämlighet.
  }
}

/** Startsidans polling av kampanjlistan (S-f). */
export const CAMPAIGNS_POLL_MS = 30_000;

/** Utan ringklocka (lokal server) pollas chattarna ofta; det kostar inga Edge Function-anrop. */
const DEV_CHAT_POLL_MS = 5_000;

function useChatSetup(api: ApiClient, auth: AuthClient, campaignId: string): ChatSetup {
  return useMemo(
    () => ({
      port: createChatPort(api, campaignId),
      campaignId,
      ...(auth.doorbell ? { doorbell: auth.doorbell } : { pollMs: DEV_CHAT_POLL_MS }),
    }),
    [api, auth, campaignId],
  );
}

/** GM:s chattar: alla chattar i kampanjen (C2). */
function GmChatScreen({ api, auth, campaignId }: { api: ApiClient; auth: AuthClient; campaignId: string }) {
  const chat = useChatSetup(api, auth, campaignId);
  return (
    <main className="gm-chats">
      <ChatPanel {...chat} />
    </main>
  );
}

/** Kan öppnas så här? (Omladdning i samma flik.) */
function canOpen(list: CampaignSummary[], o: Opened | null): Opened | null {
  const c = o && list.find((x) => x.campaignId === o.campaignId && x.stage === 'game');
  if (!c || !o) return null;
  if (o.as === 'gm') return c.role === 'gm' ? o : null;
  return c.playerId ? o : null;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Supabase kräver minst 6 tecken; vi kräver 8 som admin_create_user. */
export const PASSWORD_MIN = 8;

export const NO_EMAIL_NOTICE =
  'The email server is not running, so remember your password. You cannot reset it!';

export function LoginForm({ auth }: { auth: AuthClient }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup';
  return (
    <form
      className="login"
      aria-label={signup ? 'Create account' : 'Sign in'}
      onSubmit={async (e) => {
        e.preventDefault();
        if (signup) {
          if (password.length < PASSWORD_MIN) return setError(`The password must have at least ${PASSWORD_MIN} characters`);
          if (password !== repeat) return setError('The passwords do not match');
        }
        setBusy(true);
        const res = signup ? await auth.signUp(email, password) : await auth.signIn(email, password);
        setBusy(false);
        setError(res.error);
      }}
    >
      <h1>Vampyre: The Long Night</h1>
      {pendingInvite() && <p role="status">You have been invited to a campaign. Sign in or create an account to join it.</p>}
      {signup && <p role="note">{NO_EMAIL_NOTICE}</p>}
      <label>
        Email
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <label>
        Password
        <input
          type="password"
          autoComplete={signup ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      {signup && (
        <label>
          Repeat password
          <input
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            required
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>
        {signup ? 'Create account' : 'Sign in'}
      </button>
      <button
        type="button"
        onClick={() => {
          setMode(signup ? 'login' : 'signup');
          setError(null);
        }}
      >
        {signup ? 'I already have an account' : 'Create account'}
      </button>
    </form>
  );
}

function AccountBar({
  user,
  onHome,
  onSignOut,
}: {
  user: AuthUser;
  /** Satt när man är i en kampanj. */
  onHome: (() => void) | null;
  onSignOut: () => void;
}) {
  return (
    <div className="account-bar">
      <span>{user.email}</span>
      {onHome && (
        <button type="button" onClick={onHome}>
          Home
        </button>
      )}
      <button type="button" onClick={onSignOut}>
        Sign out
      </button>
    </div>
  );
}

/**
 * Startsidan: kampanjer man hör till och kontots vampyrer. Alla kan skapa en
 * kampanj (P32) och gå med via en inbjudningslänk (P36).
 */
function HomeScreen({
  api,
  auth,
  campaigns,
  error,
  onOpen,
  onOpenGmChats,
  onCampaignsChanged,
}: {
  api: ApiClient;
  auth: AuthClient;
  campaigns: CampaignSummary[] | null;
  error: string | null;
  onOpen: (o: Opened) => void;
  onOpenGmChats: (id: string) => void;
  /** Kampanjlistan har ändrats (ny, borttagen, gått med). */
  onCampaignsChanged: () => void;
}) {
  const now = useNow();
  // Räknas upp när vampyrerna ändras, så att lobbyerna och listan laddar om varandra.
  const [refreshKey, setRefreshKey] = useState(0);
  const changed = () => setRefreshKey((n) => n + 1);
  // GM:s uppsättning av en kampanj i lobbyläge (P27).
  const [setupFor, setSetupFor] = useState<CampaignSummary | null>(null);
  // Inbjudningslänk som väntar (sparad före inloggningen).
  const [invite, setInvite] = useState<string | null>(() => pendingInvite());
  if (setupFor) {
    return (
      <GmCampaignSetup
        api={api}
        campaignId={setupFor.campaignId}
        name={setupFor.name}
        onClose={() => {
          setSetupFor(null);
          changed();
          onCampaignsChanged();
        }}
      />
    );
  }
  return (
    <main className="home">
      {invite && (
        <JoinInvite
          api={api}
          token={invite}
          onDone={(joined) => {
            setInvite(null);
            if (joined) onCampaignsChanged();
          }}
        />
      )}
      <section aria-label="My campaigns">
        <h2>My campaigns</h2>
        {error && <p role="alert">{error}</p>}
        {!campaigns && !error && <p>Loading…</p>}
        {campaigns && campaigns.length === 0 && (
          <p>You are not in any campaign yet. Create one, or ask a GM for an invite link.</p>
        )}
        {campaigns && campaigns.length > 0 && (
          <ul className="campaign-list">
            {campaigns.map((c) => (
              <li key={c.campaignId}>
                <strong>{c.name}</strong>{' '}
                {c.stage === 'lobby' ? (
                  <CampaignLobby
                    api={api}
                    campaign={c}
                    refreshKey={refreshKey}
                    onCharactersChanged={changed}
                    onSetup={() => setSetupFor(c)}
                  />
                ) : (
                  <>
                    {c.round && (
                      <span className="campaign-round" data-testid={`campaign-round-${c.campaignId}`}>
                        {campaignLine(c.round, now, c.playerId !== null)}
                      </span>
                    )}
                    {c.role === 'gm' && (
                      <button
                        type="button"
                        onClick={() => onOpen({ campaignId: c.campaignId, as: 'gm' })}
                        aria-label={`Open GM view of ${c.name}`}
                      >
                        Open GM view
                      </button>
                    )}{' '}
                    {c.playerId ? (
                      <button type="button" onClick={() => onOpen({ campaignId: c.campaignId, as: 'player' })} aria-label={`Open ${c.name}`}>
                        Open
                      </button>
                    ) : (
                      c.role !== 'gm' && <span>No player linked yet</span>
                    )}{' '}
                    {c.role === 'gm' && (
                      // GM läser och skriver i alla chattar (C2). Spelarskärmen och GM-vyn har inga chattar för GM.
                      <button type="button" onClick={() => onOpenGmChats(c.campaignId)} aria-label={`Chats in ${c.name}`}>
                        Chats (GM)
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <NewCampaignForm
          api={api}
          onCreated={(c) => {
            onCampaignsChanged();
            setSetupFor(c);
          }}
        />
      </section>
      <CharacterList api={api} refreshKey={refreshKey} onChange={changed} />
      <ChangePassword auth={auth} />
    </main>
  );
}

/** Rondens läge som rondraden visar; uppdateras av pollingen (RT7). */
interface LiveRound {
  status: RoundStatus;
  deadline: number;
  autoResolve: boolean;
}

/** Laddar skärmen, och laddar om den när ronden har bytts. */
function ServerScreen({ api, auth, campaignId }: { api: ApiClient; auth: AuthClient; campaignId: string }) {
  const chat = useChatSetup(api, auth, campaignId);
  const [loaded, setLoaded] = useState<LoadedScreen | null>(null);
  const [live, setLive] = useState<LiveRound | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newRound, setNewRound] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await loadServerScreen(api, campaignId);
      const w = next.screen.window;
      setLoaded(next);
      setLive({ status: w.status, deadline: w.deadline, autoResolve: w.autoResolve ?? false });
      setError(null);
      setNewRound(false);
    } catch (e) {
      setError(message(e));
    }
  }, [api, campaignId]);

  useEffect(() => {
    setLoaded(null);
    void load();
  }, [load]);

  if (error && !loaded) return <p role="alert">{error}</p>;
  if (!loaded || !live) return <p>Loading…</p>;
  const s = loaded.screen;
  const banner = (
    <RoundBanner
      state={{ round: s.round, maxRounds: s.view.maxRounds, phase: s.phase, status: live.status, deadline: live.deadline, autoResolve: live.autoResolve }}
    />
  );
  return (
    <>
      <WatchRound
        api={api}
        loaded={loaded}
        onNewRound={() => setNewRound(true)}
        onReload={load}
        onStatus={(st) => setLive({ status: st.windowStatus, deadline: st.deadline, autoResolve: st.autoResolve })}
      />
      {newRound && <p role="status">New round, loading…</p>}
      {/* key: ny rond = ny skärm, så listan och panelens state nollställs. */}
      <App key={`${s.campaignId}:${s.round}:${s.phase}`} port={loaded.port} chat={chat} roundBanner={banner} />
    </>
  );
}

function WatchRound({
  api,
  loaded,
  onNewRound,
  onReload,
  onStatus,
}: {
  api: ApiClient;
  loaded: LoadedScreen;
  onNewRound: () => void;
  onReload: () => Promise<void>;
  onStatus: (s: StatusResponse) => void;
}) {
  const s = loaded.screen;
  useRoundWatcher(
    api,
    s.campaignId,
    { round: s.round, phase: s.phase },
    () => {
      onNewRound();
      void onReload();
    },
    { onStatus },
  );
  return null;
}

export function Root({ auth, api }: { auth: AuthClient; api: ApiClient }) {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [campaigns, setCampaigns] = useState<CampaignSummary[] | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [gmChats, setGmChats] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void auth.currentUser().then(setUser);
    return auth.onChange(setUser);
  }, [auth]);

  useEffect(() => {
    setCampaigns(null);
    setOpened(null);
    setGmChats(null);
    setError(null);
    if (!user) return;
    api
      .call({ op: 'campaigns' })
      .then((list) => {
        setCampaigns(list);
        // Bara efter omladdning i samma flik; annars börjar man på startsidan.
        setOpened(canOpen(list, openedCampaign()));
      })
      .catch((e: unknown) => {
        if (e instanceof ApiClientError && e.status === 401) void auth.signOut();
        setError(message(e));
      });
  }, [api, auth, user]);

  // Laddar om kampanjlistan utan att stänga något (ny kampanj, gått med via länk).
  const refreshCampaigns = () => {
    api
      .call({ op: 'campaigns' })
      .then((list) => {
        setCampaigns(list);
        setError(null);
      })
      .catch((e: unknown) => setError(message(e)));
  };

  // Startsidan frågar om kampanjerna igen var 30:e sekund och när man kommer tillbaka
  // till den, så att en kampanj som startat eller en ny rond syns utan omladdning (S-f).
  const homeVisits = useRef(0);
  useEffect(() => {
    homeVisits.current = 0;
  }, [user]);
  useEffect(() => {
    if (!user || opened || gmChats) return;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      api
        .call({ op: 'campaigns' })
        .then(setCampaigns)
        .catch(() => {
          // Nätfel: försök igen vid nästa tick.
        });
    };
    if (homeVisits.current++ > 0) refresh();
    const id = setInterval(refresh, CAMPAIGNS_POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [api, user, opened, gmChats]);

  const open = (o: Opened | null) => {
    rememberOpen(o);
    setOpened(o);
  };

  if (user === undefined) return <p>Loading…</p>;
  if (user === null) return <LoginForm auth={auth} />;

  const bar = (
    <AccountBar
      user={user}
      onHome={
        opened || gmChats
          ? () => {
              open(null);
              setGmChats(null);
            }
          : null
      }
      onSignOut={() => {
        rememberOpen(null);
        void auth.signOut();
      }}
    />
  );
  if (gmChats) {
    return (
      <>
        {bar}
        <GmChatScreen api={api} auth={auth} campaignId={gmChats} />
      </>
    );
  }
  if (!opened) {
    return (
      <>
        {bar}
        <HomeScreen
          api={api}
          auth={auth}
          campaigns={campaigns}
          error={error}
          onOpen={open}
          onOpenGmChats={setGmChats}
          onCampaignsChanged={refreshCampaigns}
        />
      </>
    );
  }
  if (opened.as === 'gm') {
    const name = campaigns?.find((c) => c.campaignId === opened.campaignId)?.name ?? 'Campaign';
    return (
      <>
        {bar}
        <GmScreen api={api} campaignId={opened.campaignId} name={name} />
      </>
    );
  }
  return (
    <>
      {bar}
      <ServerScreen api={api} auth={auth} campaignId={opened.campaignId} />
    </>
  );
}
