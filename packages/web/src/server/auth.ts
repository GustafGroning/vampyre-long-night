/**
 * Inloggning: e-post + lösenord via Supabase Auth. Spelare skapar konto själva
 * (P20); e-postbekräftelse är avstängd i Supabase eftersom ingen SMTP finns,
 * så glömda lösenord kan inte återställas. Admin kan fortfarande skapa konton.
 *
 * `AuthClient` är ett gränssnitt så att den lokala utvecklingsservern
 * (`npm run dev:server -w @vampyre/server`) kan användas utan Supabase.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { ChatDoorbell } from '../chat/chatPort';

export interface AuthUser {
  id: string;
  email: string;
}

export interface AuthClient {
  currentUser(): Promise<AuthUser | null>;
  accessToken(): Promise<string | null>;
  signIn(email: string, password: string): Promise<{ error: string | null }>;
  /** Skapar kontot och loggar in. */
  signUp(email: string, password: string): Promise<{ error: string | null }>;
  signOut(): Promise<void>;
  /**
   * Byter lösenord för den inloggade (S-c, RT8). Kontrollerar det nuvarande först.
   * Inget mejl behövs. Saknas = går inte att byta här (testklienter).
   */
  changePassword?(current: string, next: string): Promise<{ error: string | null }>;
  /** Anropas när användaren loggar in eller ut (även i en annan flik). Returnerar avregistrering. */
  onChange(cb: (user: AuthUser | null) => void): () => void;
  /** Chattarnas ringklocka (Realtime). Saknas = bara polling (lokal server). */
  doorbell?: ChatDoorbell;
}

export function createSupabaseAuth(url: string, anonKey: string): AuthClient {
  const sb: SupabaseClient = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const toUser = (u: { id: string; email?: string | undefined } | null | undefined): AuthUser | null =>
    u ? { id: u.id, email: u.email ?? '' } : null;
  return {
    async currentUser() {
      const { data } = await sb.auth.getSession();
      return toUser(data.session?.user);
    },
    async accessToken() {
      const { data } = await sb.auth.getSession();
      return data.session?.access_token ?? null;
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      return { error: error ? 'Wrong email or password' : null };
    },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email: email.trim(), password });
      if (error) return { error: `Could not create the account: ${error.message}` };
      // Utan session kräver Supabase e-postbekräftelse, som inte fungerar utan SMTP.
      if (!data.session) {
        return { error: 'The account was created but requires email confirmation, which is not enabled. Tell the person who runs the site.' };
      }
      return { error: null };
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async changePassword(current, next) {
      const { data } = await sb.auth.getSession();
      const email = data.session?.user.email;
      if (!email) return { error: 'You are not signed in' };
      // Kontrollera nuvarande lösenord: en ny inloggning med det (samma användare, ny session).
      const check = await sb.auth.signInWithPassword({ email, password: current });
      if (check.error) return { error: 'The current password is wrong' };
      const { error } = await sb.auth.updateUser({ password: next });
      return { error: error ? `Could not change the password: ${error.message}` : null };
    },
    onChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_event, session) => cb(toUser(session?.user)));
      return () => data.subscription.unsubscribe();
    },
    doorbell: supabaseDoorbell(sb),
  };
}

/**
 * Ringklockan (C8): den privata Realtime-kanalen `inbox:<user-id>`. Servern skickar
 * bara `{ campaignId, channelId }`; innehållet hämtas alltid via `game`.
 * Policyn i 20261202150000_game_chat.sql låter en bara lyssna på sin egen inbox.
 */
function supabaseDoorbell(sb: SupabaseClient): ChatDoorbell {
  return {
    subscribe(onPing, onStatus) {
      let stopped = false;
      let channel: ReturnType<SupabaseClient['channel']> | null = null;
      void (async () => {
        const { data } = await sb.auth.getSession();
        const session = data.session;
        if (!session || stopped) return;
        await sb.realtime.setAuth(session.access_token);
        if (stopped) return;
        channel = sb
          .channel(`inbox:${session.user.id}`, { config: { private: true } })
          .on('broadcast', { event: 'chat' }, (msg) => {
            const p = msg.payload as { campaignId?: unknown; channelId?: unknown } | undefined;
            if (typeof p?.campaignId === 'string' && typeof p.channelId === 'string') {
              onPing({ campaignId: p.campaignId, channelId: p.channelId });
            }
          })
          .subscribe((status) => onStatus(status === 'SUBSCRIBED'));
      })();
      return () => {
        stopped = true;
        onStatus(false);
        if (channel) void sb.removeChannel(channel);
      };
    },
  };
}

/**
 * Inloggning mot den lokala utvecklingsservern. Token sparas i sessionStorage.
 * Bara för utveckling: servern accepterar bara sina egna testkonton.
 */
export function createDevAuth(baseUrl: string): AuthClient {
  const KEY = 'vampyre-dev-token';
  const listeners = new Set<(u: AuthUser | null) => void>();
  const read = (): { token: string; user: AuthUser } | null => {
    try {
      const raw = sessionStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as { token: string; user: AuthUser }) : null;
    } catch {
      return null;
    }
  };
  const write = (v: { token: string; user: AuthUser } | null) => {
    try {
      if (v) sessionStorage.setItem(KEY, JSON.stringify(v));
      else sessionStorage.removeItem(KEY);
    } catch {
      // sessionStorage kan saknas; då gäller inloggningen bara sidan.
    }
    for (const l of listeners) l(v?.user ?? null);
  };
  let memory = read();
  const post = (path: string, body: unknown) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
  return {
    async currentUser() {
      return memory?.user ?? null;
    },
    async accessToken() {
      return memory?.token ?? null;
    },
    async signIn(email, password) {
      const res = await post('/dev/login', { email, password });
      if (!res?.ok) return { error: 'Wrong email or password' };
      memory = (await res.json()) as { token: string; user: AuthUser };
      write(memory);
      return { error: null };
    },
    async signUp(email, password) {
      const res = await post('/dev/signup', { email, password });
      if (!res?.ok) {
        const body = (await res?.json().catch(() => null)) as { error?: string } | null;
        return { error: `Could not create the account: ${body?.error ?? 'unknown error'}` };
      }
      memory = (await res.json()) as { token: string; user: AuthUser };
      write(memory);
      return { error: null };
    },
    async signOut() {
      memory = null;
      write(null);
    },
    async changePassword(current, next) {
      if (!memory) return { error: 'You are not signed in' };
      const check = await post('/dev/login', { email: memory.user.email, password: current });
      if (!check?.ok) return { error: 'The current password is wrong' };
      const res = await fetch(`${baseUrl}/dev/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memory.token}` },
        body: JSON.stringify({ password: next }),
      }).catch(() => null);
      if (!res?.ok) {
        const body = (await res?.json().catch(() => null)) as { error?: string } | null;
        return { error: `Could not change the password: ${body?.error ?? 'unknown error'}` };
      }
      return { error: null };
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
