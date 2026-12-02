/**
 * Klanens boon och curse som text (regelboken: "Your clan gives you a Boon and a
 * Curse"). Samma källa i byggformuläret och i vampyrpanelen: `Content.clans`.
 */
import type { Clan, Content } from '@vampyre/engine';
import type { ClanSummary } from './model';

export function clanSummary(content: Content, clan: Clan): ClanSummary {
  const c = content.clans[clan];
  return {
    name: c.name,
    boon: { name: c.boon.name, text: c.boon.text },
    curse: { name: c.curse.name, text: c.curse.text },
  };
}
