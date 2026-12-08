/** Små hjälpare för GM-vyn. All text på sidan är på engelska. */
import type { RoundStatus } from '@vampyre/server/api';

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export const STATUS_LABEL: Record<RoundStatus, string> = {
  open: 'Open for actions',
  closed: 'Closed for review',
  resolved: 'Resolved',
  suspended: 'Paused (waiting for combat)',
};

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const pretty = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const prettyKey = pretty;

export function titleText(title: string | null, disguise: string | null): string {
  if (!title) return 'No title';
  return disguise ? `${pretty(title)} (disguised as ${pretty(disguise)})` : pretty(title);
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}
