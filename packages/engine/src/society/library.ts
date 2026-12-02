/**
 * Debattbiblioteket (SPEC Part C #9). Regeldokumentet har bara ett exempel,
 * Camarilla Segregation; resten är provisoriska platshållare byggda av samma
 * primitiver tills designern skriver riktiga (SOC2, BACKLOG).
 */
import type { DebateTemplate } from './types.js';

const CAMARILLA = { controllerFactions: ['camarilla'] } as const;

export const DEBATE_LIBRARY: readonly DebateTemplate[] = [
  {
    key: 'camarilla_segregation',
    title: 'Camarilla Segregation',
    text: 'A call to separate organized camarilla vampires from independent troublemakers.',
    fromRulebook: true,
    options: [
      {
        id: 'separate',
        name: 'YES, WE MUST SEPARATE!',
        text:
          'All camarilla cities gain the special Camarilla segregation: the cost to Move into the city is increased by 10 blood for all non-camarilla vampires. The Move action costs all camarilla vampires an additional 10 blood for 3 rounds.',
        innerCircleVp: true,
        effects: [
          {
            kind: 'action_cost',
            actionId: 'move',
            actionName: 'Move',
            amount: 10,
            who: { excludeFactions: ['camarilla'] },
            rounds: null,
            intoCities: CAMARILLA,
          },
          { kind: 'action_cost', actionId: 'move', actionName: 'Move', amount: 10, who: { factions: ['camarilla'] }, rounds: 3 },
        ],
      },
      {
        id: 'maintain',
        name: 'NO, WE MUST MAINTAIN OUR INFLUENCE!',
        text: 'All camarilla cities lose 1 stability. For the next 3 rounds the Move action is free for camarilla vampires.',
        innerCircleVp: false,
        effects: [
          { kind: 'city_stat', stat: 'stability', amount: -1, cities: CAMARILLA },
          { kind: 'action_cost', actionId: 'move', actionName: 'Move', amount: 'free', who: { factions: ['camarilla'] }, rounds: 3 },
        ],
      },
    ],
  },
  {
    key: 'tithe_for_the_tower',
    title: 'A Tithe for the Tower',
    text: 'The elders demand that the rulers of the cities pay for the upkeep of kindred society.',
    fromRulebook: false,
    options: [
      {
        id: 'princes_pay',
        name: 'THE PRINCES SHALL PAY!',
        text: 'Every Prince pays 25 blood to the elders.',
        innerCircleVp: true,
        effects: [{ kind: 'blood', amount: -25, who: { titles: ['prince'] } }],
      },
      {
        id: 'barons_pay',
        name: 'LET THE REBELS PAY!',
        text: 'Every Baron pays 25 blood to the elders.',
        innerCircleVp: false,
        effects: [{ kind: 'blood', amount: -25, who: { titles: ['baron'] } }],
      },
    ],
  },
  {
    key: 'the_masquerade_slips',
    title: 'The Masquerade Slips',
    text: 'Rumours of the undead spread in the press. Should kindred society tighten its grip on the kine?',
    fromRulebook: false,
    options: [
      {
        id: 'crackdown',
        name: 'SILENCE THE PRESS!',
        text: 'All cities gain 1 masquerade. Bleed costs every vampire 5 blood for 2 rounds.',
        innerCircleVp: true,
        effects: [
          { kind: 'city_stat', stat: 'masquerade', amount: 1, cities: 'all' },
          { kind: 'action_cost', actionId: 'bleed', actionName: 'Bleed', amount: 5, who: {}, rounds: 2 },
        ],
      },
      {
        id: 'feast',
        name: 'THE NIGHT IS OURS!',
        text: 'All cities lose 1 masquerade. Every vampire gains 10 blood.',
        innerCircleVp: false,
        effects: [
          { kind: 'city_stat', stat: 'masquerade', amount: -1, cities: 'all' },
          { kind: 'blood', amount: 10, who: {} },
        ],
      },
    ],
  },
  {
    key: 'control_of_the_ports',
    title: 'Control of the Ports',
    text: 'The harbours are the arteries of the isles. Who should be allowed to sail them?',
    fromRulebook: false,
    options: [
      {
        id: 'camarilla_ports',
        name: 'THE SEA BELONGS TO THE CAMARILLA!',
        text: 'Sail costs all non-camarilla vampires an additional 10 blood for 3 rounds.',
        innerCircleVp: true,
        effects: [
          { kind: 'action_cost', actionId: 'sail', actionName: 'Sail', amount: 10, who: { excludeFactions: ['camarilla'] }, rounds: 3 },
        ],
      },
      {
        id: 'open_ports',
        name: 'OPEN THE PORTS!',
        text: 'Sail costs every vampire 5 blood less for 3 rounds.',
        innerCircleVp: false,
        effects: [{ kind: 'action_cost', actionId: 'sail', actionName: 'Sail', amount: -5, who: {}, rounds: 3 }],
      },
    ],
  },
];
