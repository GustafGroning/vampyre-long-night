/** Vampiric Society-fliken: debatter och effekter ur spelarens `PlayerView`. */
import type { DebateView, PlayerView } from '@vampyre/engine';
import type { SocietyDebate, SocietyEffect, SocietyModel } from './model';

function debate(d: DebateView): SocietyDebate {
  const totals = d.result?.totals ?? null;
  return {
    id: d.id,
    round: d.round,
    title: d.title,
    text: d.text,
    options: d.options.map((o) => ({
      id: o.id,
      name: o.name,
      text: o.text,
      effectLines: [...o.effectLines],
      votes: totals ? (totals[o.id] ?? 0) : null,
      winner: d.result?.winningOptionId === o.id,
    })),
    totalVotes: totals ? Object.values(totals).reduce((s, n) => s + n, 0) : null,
    myVotes: { ...d.myVotes },
  };
}

function duration(from: number, until: number | null): string {
  if (until === null) return from > 0 ? `Permanent, from round ${from}` : 'Permanent';
  if (from === until) return `Round ${from} only`;
  return `Rounds ${from}–${until}`;
}

export function buildSocietyModel(view: PlayerView): SocietyModel {
  const regular = view.debates.filter((d) => d.kind === 'regular');
  const current = regular.find((d) => d.round === view.round && d.result === null) ?? null;
  const past = regular.filter((d) => d.result !== null).sort((a, b) => b.round - a.round);
  const debateRound = new Map<string, number>(view.debates.map((d) => [d.id, d.round]));
  const effects: SocietyEffect[] = view.societyEffects.map((e) => {
    const round = debateRound.get(e.debateId);
    return {
      id: e.id,
      text: e.text,
      source: `${e.debateTitle}${round !== undefined ? ` (round ${round})` : ''}: ${e.optionName}`,
      duration: duration(e.startsRound, e.expiresAfterRound),
      active: e.startsRound <= view.round,
    };
  });
  return { current: current ? debate(current) : null, past: past.map(debate), effects };
}
