/**
 * Byta lösenord inloggad (S-c, RT8). Kräver inget mejl: Supabase `auth.updateUser`.
 * Det nuvarande lösenordet kontrolleras först, så att någon vid en olåst dator inte
 * kan byta det.
 */
import { useState } from 'react';
import type { AuthClient } from '../server/auth';
import { PASSWORD_MIN } from '../Root';

export function ChangePassword({ auth }: { auth: AuthClient }) {
  const change = auth.changePassword?.bind(auth);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!change) return null;
  if (!open) {
    return (
      <section aria-label="Account" className="account">
        <h2>Account</h2>
        {done && <p role="status">Your password is changed.</p>}
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            setDone(false);
          }}
        >
          Change password
        </button>
      </section>
    );
  }
  return (
    <section aria-label="Account" className="account">
      <h2>Account</h2>
      <form
        aria-label="Change password"
        onSubmit={async (e) => {
          e.preventDefault();
          if (next.length < PASSWORD_MIN) return setError(`The new password must have at least ${PASSWORD_MIN} characters`);
          if (next !== repeat) return setError('The new passwords do not match');
          if (next === current) return setError('The new password is the same as the current one');
          setBusy(true);
          const res = await change(current, next);
          setBusy(false);
          if (res.error) return setError(res.error);
          setError(null);
          setCurrent('');
          setNext('');
          setRepeat('');
          setOpen(false);
          setDone(true);
        }}
      >
        <label>
          Current password
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </label>
        <label>
          New password
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </label>
        <label>
          Repeat new password
          <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required />
        </label>
        <p role="note">There is no email server, so a forgotten password cannot be reset. Keep the new one safe.</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>
          Save new password
        </button>{' '}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Cancel
        </button>
      </form>
    </section>
  );
}
