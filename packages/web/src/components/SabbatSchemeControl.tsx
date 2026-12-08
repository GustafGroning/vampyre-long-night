import type { SabbatSchemeInfo } from '../screen/model';

/**
 * Sabbat schemes (2.0): Sabbaten får X+1 extra actions (X = antal Sabbat-spelare)
 * som de måste fördela i samförstånd. Varje Sabbat-spelare skickar samma
 * fördelning med sin lista; skiljer de sig får ingen några (C2). Visas bara för Sabbat.
 */
export function SabbatSchemeControl({
  info,
  allocation,
  locked,
  onChange,
}: {
  info: SabbatSchemeInfo | null;
  allocation: Record<string, number>;
  locked: boolean;
  onChange: (next: Record<string, number>) => void;
}) {
  if (!info) return null;
  const set = (id: string, n: number) => onChange({ ...allocation, [id]: Math.max(0, n) });
  return (
    <div className="sabbat-scheme" data-testid="sabbat-scheme">
      <div className="sabbat-scheme-head">
        Sabbat schemes: {info.allocated}/{info.max} extra actions given out
      </div>
      <p className="sabbat-scheme-help">
        Every Sabbat player must send the same split. If the splits differ, nobody gets the extra actions.
      </p>
      <ul>
        {info.members.map((m) => {
          const n = allocation[m.id] ?? 0;
          return (
            <li key={m.id} data-testid={`scheme-${m.id}`}>
              <span>
                {m.you ? `${m.name} (you)` : m.name}: {n}
              </span>
              {!locked && (
                <>
                  <button type="button" aria-label={`One fewer extra action for ${m.name}`} disabled={n === 0} onClick={() => set(m.id, n - 1)}>
                    −
                  </button>
                  <button
                    type="button"
                    aria-label={`One more extra action for ${m.name}`}
                    disabled={info.allocated >= info.max}
                    onClick={() => set(m.id, n + 1)}
                  >
                    +
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
