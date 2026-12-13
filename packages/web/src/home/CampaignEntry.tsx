/**
 * Vägarna in i en kampanj från startsidan (P32, P36): skapa en egen (man blir
 * GM i den) eller gå med via en inbjudningslänk från en GM. Ingen design.
 */
import { useEffect, useState } from 'react';
import type { CampaignSummary, InviteInfoResponse } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { clearInvite } from '../server/invite';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

/** Spelets tak (motorns lobby). */
const MAX_PLAYERS = 20;

/** "New campaign": namn och antal spelare. Skaparen blir GM och hamnar i uppsättningen. */
export function NewCampaignForm({ api, onCreated }: { api: ApiClient; onCreated: (c: CampaignSummary) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(MAX_PLAYERS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        New campaign
      </button>
    );
  }
  return (
    <form
      aria-label="New campaign"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const trimmed = name.trim();
          const { campaignId } = await api.call({ op: 'gm_create_lobby', name: trimmed, maxPlayers });
          setOpen(false);
          setName('');
          setError(null);
          onCreated({ campaignId, name: trimmed, role: 'gm', playerId: null, stage: 'lobby' });
        } catch (err) {
          setError(message(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="hint">You become the GM of the campaign. Invite players with a link once it is created.</p>
      <label>
        Campaign name <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required />
      </label>{' '}
      <label>
        Max players{' '}
        <input
          type="number"
          min={1}
          max={MAX_PLAYERS}
          value={maxPlayers}
          onChange={(e) => setMaxPlayers(Math.min(MAX_PLAYERS, Math.max(1, Number(e.target.value) || 1)))}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || !name.trim()}>
        Create campaign
      </button>{' '}
      <button type="button" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

/** En inbjudningslänk som väntar: visa kampanjen och gå med (P36). */
export function JoinInvite({ api, token, onDone }: { api: ApiClient; token: string; onDone: (joined: boolean) => void }) {
  const [info, setInfo] = useState<InviteInfoResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .call({ op: 'invite_info', token })
      .then((i) => live && setInfo(i))
      .catch((e: unknown) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [api, token]);

  const dismiss = (joined: boolean) => {
    clearInvite();
    onDone(joined);
  };

  return (
    <section aria-label="Campaign invite" className="invite">
      <h2>Campaign invite</h2>
      {!info && !error && <p>Loading…</p>}
      {error && <p role="alert">{error}</p>}
      {info && info.member && <p>You are already in {info.name}.</p>}
      {info && !info.member && info.closedReason && (
        <p role="alert">
          You cannot join {info.name}. {info.closedReason}
        </p>
      )}
      {info && !info.member && !info.closedReason && (
        <>
          <p>You have been invited to {info.name}.</p>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api.call({ op: 'invite_join', token });
                dismiss(true);
              } catch (e) {
                setError(message(e));
                setBusy(false);
              }
            }}
          >
            Join {info.name}
          </button>{' '}
        </>
      )}
      <button type="button" onClick={() => dismiss(false)}>
        {info && !info.member && !info.closedReason ? 'Not now' : 'Dismiss'}
      </button>
    </section>
  );
}
