/**
 * Problems och specials som en stad kan börja kampanjen med (GM:s uppsättning,
 * K17). Long Night 2.0 har ingen lista; problemen är regelbokens stadsexempel
 * (NYC) och specials är de som motorn redan känner. Bara text än: startproblemens
 * mekanik är en designerfråga (BACKLOG).
 */
import type { StartingFeature } from './maps/types.js';
import { PRIMOGEN_SPECIALS } from './minions.js';

export interface StartingFeatureLibrary {
  readonly problems: readonly StartingFeature[];
  readonly specials: readonly StartingFeature[];
}

export const STARTING_FEATURE_LIBRARY: StartingFeatureLibrary = {
  problems: [
    { key: 'sabbat_presence', name: 'Sabbat presence', text: 'Sabbat packs hunt in the streets of this city.' },
    { key: 'anarch_presence', name: 'Anarch presence', text: 'Anarch agitators stir up the young kindred of this city.' },
    {
      key: 'independent_gangrels',
      name: 'Independent Gangrels',
      text: 'A band of independent Gangrel roams the parks and outskirts of this city.',
    },
    { key: 'too_many_vampires', name: 'Too many vampires', text: '-20 Blood flow, -1 MS each turn.' },
  ],
  specials: [
    ...(['elysium', 'camarilla_order', 'secure_haven'] as const).map((key) => ({ key, ...PRIMOGEN_SPECIALS[key] })),
    { key: 'capital_of_the_world', name: 'Capital of the world', text: '+1 Stealth on all personal actions.' },
  ],
};

/**
 * Specialen som alltid finns i en Inner Circle-spelares startstad (Trello "GM
 * kampanj set up"). Effekten saknas i Long Night 2.0 (BACKLOG).
 */
export const INNER_CIRCLE_STRONGHOLD: StartingFeature = {
  key: 'inner_circle_stronghold',
  name: 'Inner Circle Stronghold',
  text: 'The seat of a member of the Inner Circle.',
};
