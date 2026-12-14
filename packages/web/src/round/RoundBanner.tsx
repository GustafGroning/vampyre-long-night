/**
 * Rondraden på spelarskärmen (S-g, RT7): rond, deadline i spelarens tidszon, tid
 * kvar och vad som händer vid deadline. Uppdateras varje halvminut.
 */
import { useEffect, useState } from 'react';
import { roundText, type RoundState } from './roundText';

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function RoundBanner({ state }: { state: RoundState }) {
  const now = useNow();
  const { title, detail } = roundText(state, now);
  return (
    <div className="round-banner" role="status" aria-label="Round">
      <strong>{title}</strong>
      {detail && <span> {detail}</span>}
    </div>
  );
}
