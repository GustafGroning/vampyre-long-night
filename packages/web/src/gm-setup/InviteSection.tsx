/**
 * GM:s del av uppsättningen som gäller vilka som är med (P34–P37):
 * inbjudningslänken (skapa, kopiera, byt, återkalla), kampanjens GM:er och
 * borttagning av kampanjen. Ingen design; bara flödet.
 */
import { useEffect, useState } from 'react';
import type { GmLobbyResponse, GmLobbyRow } from '@vampyre/server/api';
import type { ApiClient } from '../server/apiClient';
import { inviteUrl } from '../server/invite';

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const who = (r: GmLobbyRow) => r.displayName ?? r.email ?? r.userId;

export function InviteSection({
  api,
  campaignId,
  name,
  lobby,
  busy,
  run,
  onDeleted,
}: {
  api: ApiClient;
  campaignId: string;
  name: string;
  lobby: GmLobbyResponse;
  busy: boolean;
  run: (op: () => Promise<GmLobbyResponse>, keepDraft?: boolean, done?: string) => Promise<boolean>;
  onDeleted: () => void;
}) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    api
      .call({ op: 'gm_invite', campaignId })
      .then((r) => setToken(r.token))
      .catch((e: unknown) => setError(message(e)));
  }, [api, campaignId]);

  const invite = async (op: 'gm_invite_reset' | 'gm_invite_revoke') => {
    try {
      setToken((await api.call({ op, campaignId })).token);
      setCopied(false);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  };

  const link = token ? inviteUrl(token) : null;
  const gms = lobby.rows.filter((r) => r.role === 'gm');

  return (
    <>
      <section aria-label="Invite players">
        <h3>Invite players</h3>
        <p className="hint">
          Send this link to your players yourself (for example on Discord). Anyone with the link can join while the campaign is in setup;
          they create an account first if they have none. Make a new link to stop the old one from working.
        </p>
        {token === undefined && !error && <p>Loading…</p>}
        {link ? (
          <p>
            <input aria-label="Invite link" readOnly value={link} size={60} onFocus={(e) => e.currentTarget.select()} />{' '}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(link).then(
                  () => setCopied(true),
                  () => setCopied(false),
                );
              }}
            >
              Copy link
            </button>{' '}
            <button type="button" onClick={() => void invite('gm_invite_reset')}>
              New link
            </button>{' '}
            <button type="button" onClick={() => void invite('gm_invite_revoke')}>
              Turn off link
            </button>
            {copied && <span role="status"> Copied.</span>}
          </p>
        ) : (
          token === null && (
            <button type="button" onClick={() => void invite('gm_invite_reset')}>
              Create invite link
            </button>
          )
        )}
        {error && <p role="alert">{error}</p>}
      </section>

      <section aria-label="Game masters">
        <h3>Game masters</h3>
        <p className="hint">
          Every GM can set up, start and run the campaign. Make a player a GM in the table above. A GM can also play if they get a title.
        </p>
        <ul>
          {gms.map((r) => (
            <li key={r.userId}>
              {who(r)}{' '}
              <button
                type="button"
                disabled={busy || gms.length <= 1}
                aria-label={`Remove ${who(r)} as GM`}
                onClick={() =>
                  void run(async () => {
                    await api.call({ op: 'gm_set_role', campaignId, userId: r.userId, role: 'player' });
                    return api.call({ op: 'gm_lobby', campaignId });
                  })
                }
              >
                Remove as GM
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Delete campaign">
        <h3>Delete campaign</h3>
        {!confirmDelete ? (
          <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete {name}
          </button>
        ) : (
          <p>
            This removes the campaign, its setup and its players' choices. It cannot be undone.{' '}
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                try {
                  await api.call({ op: 'gm_delete_lobby', campaignId });
                  onDeleted();
                } catch (e) {
                  setError(message(e));
                  setConfirmDelete(false);
                }
              }}
            >
              Yes, delete {name}
            </button>{' '}
            <button type="button" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
          </p>
        )}
      </section>
    </>
  );
}
