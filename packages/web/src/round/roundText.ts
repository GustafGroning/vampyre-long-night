/**
 * Text om rondens läge (RT7): rondraden på spelarskärmen och startsidan.
 * Rena funktioner; tiden visas i webbläsarens tidszon. All text på engelska.
 */
import type { RoundStatus } from '@vampyre/server/api';

export interface RoundState {
  round: number;
  maxRounds: number;
  phase: string;
  status: RoundStatus;
  /** Epoch ms. */
  deadline: number;
  /** Okänt (äldre server) = som av. */
  autoResolve?: boolean;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "2 days 3 hours", "5 hours 10 minutes", "12 minutes", "less than a minute". */
export function timeLeft(ms: number): string {
  if (ms < MINUTE) return 'less than a minute';
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const d = Math.floor(ms / DAY);
  const h = Math.floor((ms % DAY) / HOUR);
  const m = Math.floor((ms % HOUR) / MINUTE);
  if (d > 0) return h > 0 ? `${plural(d, 'day')} ${plural(h, 'hour')}` : plural(d, 'day');
  if (h > 0) return m > 0 ? `${plural(h, 'hour')} ${plural(m, 'minute')}` : plural(h, 'hour');
  return plural(m, 'minute');
}

export function formatDeadline(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Rubrik och förklaring för rondens läge. */
export function roundText(s: RoundState, now: number): { title: string; detail: string } {
  if (s.phase === 'finished') return { title: 'The campaign is over', detail: '' };
  const title = `Round ${s.round} of ${s.maxRounds}`;
  switch (s.status) {
    case 'open': {
      if (now >= s.deadline) {
        return {
          title: `${title}: deadline passed`,
          detail: s.autoResolve ? 'The round is being resolved.' : 'Submissions are closed. Waiting for the GM to resolve the round.',
        };
      }
      return {
        title: `${title}: deadline ${formatDeadline(s.deadline)} (in ${timeLeft(s.deadline - now)})`,
        detail: s.autoResolve
          ? 'The round resolves at the deadline, or earlier if every player has locked their list.'
          : 'The GM resolves the round after the deadline.',
      };
    }
    case 'closed':
      return { title: `${title}: closed`, detail: 'Submissions are closed. Results come when the round is resolved.' };
    case 'suspended':
      return { title: `${title}: paused`, detail: 'The resolution is paused by a combat. Waiting for the GM.' };
    default:
      return { title, detail: '' };
  }
}

/** Startsidans rad för en startad kampanj (RT6). `player` = användaren har en vampyr i den. */
export function campaignLine(
  info: RoundState & { submitted: boolean; locked: boolean },
  now: number,
  player: boolean,
): string {
  const { title } = roundText(info, now);
  if (info.phase === 'finished') return title;
  if (!player || info.status !== 'open' || now >= info.deadline) return title;
  const mine = info.locked ? 'your actions are submitted' : info.submitted ? 'your actions are saved but not locked' : 'you have not submitted actions';
  return `${title}. ${mine[0]!.toUpperCase()}${mine.slice(1)}.`;
}
