import type { RoleId } from '@game-judge/game-engine/games/werewolf/public';

import type { NightActions } from './nightScript';

export interface NightScenario {
  readonly name: string;
  readonly roles: readonly RoleId[];
  readonly choices: NightActions;
  readonly randomSeed?: string;
  readonly witchCanSelfHeal?: boolean;
}

type NamedChoices = readonly [name: string, choices: NightActions];

const VILLAGERS = ['villager', 'villager', 'villager', 'villager'] as const;
const WOLVES = ['wolf', 'wolf', 'wolf'] as const;
const STANDARD = [...VILLAGERS, ...WOLVES, 'wolf', 'seer', 'witch', 'hunter', 'idiot'] as const;
const BLOOD_MOON = [
  ...VILLAGERS,
  ...WOLVES,
  'bloodMoon',
  'seer',
  'witch',
  'idiot',
  'witcher',
] as const;
const DREAM = [
  ...VILLAGERS,
  ...WOLVES,
  'darkWolfKing',
  'seer',
  'witch',
  'hunter',
  'dreamcatcher',
] as const;
const ECLIPSE = [
  ...VILLAGERS,
  ...WOLVES,
  'eclipseWolfQueen',
  'seer',
  'witch',
  'guard',
  'sequencePrince',
] as const;
const GARGOYLE = [
  ...VILLAGERS,
  ...WOLVES,
  'gargoyle',
  'seer',
  'witch',
  'hunter',
  'graveyardKeeper',
] as const;
const GUARD = [
  ...VILLAGERS,
  ...WOLVES,
  'darkWolfKing',
  'seer',
  'witch',
  'hunter',
  'guard',
] as const;
const MAGICIAN = [
  ...VILLAGERS,
  ...WOLVES,
  'darkWolfKing',
  'seer',
  'witch',
  'hunter',
  'magician',
] as const;
const PSYCHIC = [
  ...VILLAGERS,
  ...WOLVES,
  'wolfRobot',
  'psychic',
  'witch',
  'hunter',
  'guard',
] as const;
const PURE_WHITE = [
  ...VILLAGERS,
  ...WOLVES,
  'wolfWitch',
  'guard',
  'witch',
  'hunter',
  'pureWhite',
] as const;
const SEED = [...VILLAGERS, ...WOLVES, 'seedWolf', 'seer', 'witch', 'knight', 'guard'] as const;
const SPIRIT = [
  ...VILLAGERS,
  ...WOLVES,
  'spiritKnight',
  'seer',
  'witch',
  'hunter',
  'guard',
] as const;
const QUEEN = [...VILLAGERS, ...WOLVES, 'wolfQueen', 'seer', 'witch', 'knight', 'guard'] as const;
const SCARLET = [
  ...VILLAGERS,
  ...WOLVES,
  'scarletWolfKing',
  'seer',
  'witch',
  'guard',
  'beeHunter',
] as const;
const SCARLET_SWAP = [
  ...VILLAGERS,
  ...WOLVES,
  'scarletWolfKing',
  'seer',
  'witch',
  'magician',
  'beeHunter',
] as const;
const SCARLET_LOCK = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'nightmare',
  'scarletWolfKing',
  'seer',
  'witch',
  'guard',
  'beeHunter',
] as const;
const SCARLET_SHELTER = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'eclipseWolfQueen',
  'scarletWolfKing',
  'seer',
  'witch',
  'guard',
  'beeHunter',
] as const;
const SCARLET_MASKED = [
  ...VILLAGERS,
  ...WOLVES,
  'scarletWolfKing',
  'seer',
  'witch',
  'maskedMan',
  'beeHunter',
] as const;
const SCARLET_COUPLE = [
  ...VILLAGERS,
  ...WOLVES,
  'scarletWolfKing',
  'seer',
  'witch',
  'cupid',
  'beeHunter',
] as const;
const SCARLET_NO_PACK = [
  'scarletWolfKing',
  'seer',
  'witch',
  'guard',
  'beeHunter',
  ...VILLAGERS,
] as const;
const SCARLET_SEED = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'seedWolf',
  'scarletWolfKing',
  'seer',
  'witch',
  'guard',
  'beeHunter',
] as const;
const ROBOT_SEER = [
  ...VILLAGERS,
  ...WOLVES,
  'wolfRobot',
  'seer',
  'witch',
  'magician',
  'guard',
] as const;
const ROBOT_HUNTER = [
  'villager',
  'villager',
  'villager',
  'hunter',
  ...WOLVES,
  'wolfRobot',
  'seer',
  'witch',
  'guard',
  'psychic',
] as const;
const GIRL = [...VILLAGERS, ...WOLVES, 'wolfGirl', 'seer', 'poisoner', 'hunter', 'guard'] as const;
const AWAKENED = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'awakenedGargoyle',
  'seer',
  'witch',
  'hunter',
  'guard',
  'graveyardKeeper',
] as const;
const NIGHTMARE = [
  ...VILLAGERS,
  ...WOLVES,
  'nightmare',
  'seer',
  'witch',
  'hunter',
  'guard',
] as const;
const PIPER = [
  'piper',
  'wolf',
  'wolf',
  'seer',
  'witch',
  'hunter',
  'guard',
  ...VILLAGERS,
  'villager',
] as const;
const SHADOW = [
  'shadow',
  'avenger',
  'slacker',
  ...WOLVES,
  'seer',
  'witch',
  'guard',
  'villager',
  'villager',
  'villager',
] as const;
const ELDERS = [
  'silenceElder',
  'votebanElder',
  'guard',
  'seer',
  'witch',
  'hunter',
  ...WOLVES,
  'villager',
  'villager',
  'villager',
] as const;
const MIRROR = [
  'villager',
  'villager',
  'villager',
  ...WOLVES,
  'darkWolfKing',
  'seer',
  'mirrorSeer',
  'witch',
  'guard',
  'knight',
] as const;
const DRUNK = [...MIRROR.slice(0, -1), 'drunkSeer'] as const;
const STEP_COVERAGE = [
  'magician',
  'slacker',
  'wildChild',
  'pureWhite',
  'wolfWitch',
  'guard',
  'wolf',
  'wolf',
  'wolfQueen',
  'witch',
  'gargoyle',
  'psychic',
] as const;
const POISONER_COVERAGE = [
  'crow',
  'poisoner',
  'hunter',
  'dreamcatcher',
  'seer',
  ...WOLVES,
  'darkWolfKing',
  'villager',
  'villager',
  'villager',
] as const;

const HIDDEN_WOLF_TAIL = ['hiddenWolf', 'seer', 'witch', 'hunter', 'guard'] as const;
const HIDDEN_WOLF_NIGHTMARE = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'nightmare',
  ...HIDDEN_WOLF_TAIL,
] as const;
const HIDDEN_WOLF_GIRL = [...VILLAGERS, 'wolf', 'wolf', 'wolfGirl', ...HIDDEN_WOLF_TAIL] as const;
const HIDDEN_WOLF_AWAKENED = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'awakenedGargoyle',
  ...HIDDEN_WOLF_TAIL,
] as const;
const WOLF_GIRL_MIRROR = [
  ...VILLAGERS,
  ...WOLVES,
  'wolfGirl',
  'seer',
  'mirrorSeer',
  'witch',
  'guard',
] as const;

const SEED_TAIL = ['seedWolf', 'seer', 'witch'] as const;
const SEED_MAGICIAN = [...VILLAGERS, ...WOLVES, ...SEED_TAIL, 'magician', 'guard'] as const;
const SEED_CUPID = [...VILLAGERS, ...WOLVES, ...SEED_TAIL, 'cupid', 'guard'] as const;
const SEED_HUNTER = [...VILLAGERS, ...WOLVES, ...SEED_TAIL, 'hunter', 'guard'] as const;
const SEED_WOLF_SIDE = [
  ...VILLAGERS,
  'wolf',
  'wolfWitch',
  'seedWolf',
  'wolfRobot',
  'seer',
  'witch',
  'knight',
  'guard',
] as const;

const AWAKENED_WOLF_ROBOT = [
  ...VILLAGERS,
  'wolf',
  'wolf',
  'awakenedGargoyle',
  'wolfRobot',
  'seer',
  'witch',
  'hunter',
  'guard',
] as const;

const MASKED_TAIL = ['seer', 'witch', 'maskedMan'] as const;
const MASKED_DREAM = [...VILLAGERS, ...WOLVES, 'wolf', ...MASKED_TAIL, 'dreamcatcher'] as const;
const MASKED_CUPID = [...VILLAGERS, ...WOLVES, 'wolf', ...MASKED_TAIL, 'cupid'] as const;
const MASKED_QUEEN = [...VILLAGERS, ...WOLVES, 'wolfQueen', ...MASKED_TAIL, 'guard'] as const;
const WILD_CHILD = [
  ...VILLAGERS,
  ...WOLVES,
  'wildChild',
  'guard',
  'witch',
  'dreamcatcher',
  'magician',
] as const;

const idolOutcomes: readonly [string, NightActions, boolean][] = [
  ['attack kills idol', { wolf: 0 }, true],
  ['poison kills idol', { witch: { save: null, poison: 0 } }, true],
  ['dream link kills idol', { dreamcatcher: 0, wolf: 10 }, true],
  ['antidote saves idol', { wolf: 0, witch: { save: 0, poison: null } }, false],
  ['guard saves idol', { wolf: 0, guard: 0 }, false],
  ['another player dies', { wolf: 1 }, false],
  ['child dies first', { wolf: 7 }, false],
  ['both die', { wolf: 0, witch: { save: null, poison: 7 } }, false],
  ['swapped idol dies', { magician: { targets: [0, 1] }, wolf: 0 }, true],
];

export const WILD_CHILD_CASES = idolOutcomes.map(([name, actions, transformed]) => ({
  name: `wild child: ${name}`,
  roles: WILD_CHILD,
  choices: { wildChild: 0, ...actions },
  transformed,
}));

function scenarios(
  board: string,
  roles: readonly RoleId[],
  entries: readonly NamedChoices[],
): readonly NightScenario[] {
  return entries.map(([name, choices]) => ({ name: `${board}: ${name}`, roles, choices }));
}

export const NIGHT_SCENARIOS: readonly NightScenario[] = [
  ...scenarios('standard seer', STANDARD, [
    ['villager', { wolf: 1, seer: 0 }],
    ['wolf', { wolf: 0, seer: 4 }],
    ['skip', { wolf: 0, seer: null }],
    ['witch', { wolf: 0, seer: 9 }],
    ['idiot', { wolf: 0, seer: 11 }],
  ]),
  ...scenarios('wolf vote', STANDARD, [
    [
      'majority decides when one wolf disagrees',
      { wolf: { votesBySeat: { 4: 0, 5: 0, 6: 0, 7: 1 } }, seer: 2 },
    ],
    [
      'an even split is settled by lot',
      { wolf: { votesBySeat: { 4: 0, 5: 0, 6: 1, 7: 1 } }, seer: 2 },
    ],
    [
      'one wolf abstains and the rest agree',
      { wolf: { votesBySeat: { 4: 0, 5: 0, 6: 0, 7: null } }, seer: 2 },
    ],
  ]),
  ...scenarios('intermediate standard night', STANDARD, [
    ['wolf attack and seer check', { wolf: 0, seer: 1 }],
    ['witch saves', { wolf: 0, witch: { save: 0, poison: null }, seer: 1 }],
    ['witch poisons', { wolf: 0, witch: { save: null, poison: 2 }, seer: 1 }],
  ]),
  ...scenarios('blood moon', BLOOD_MOON, [
    ['villager', { wolf: 1, seer: 0 }],
    ['blood moon', { wolf: 0, seer: 7 }],
    ['skip', { wolf: 0, seer: null }],
    ['witcher', { wolf: 0, seer: 11 }],
  ]),
  ...scenarios('dreamcatcher', DREAM, [
    ['dream another', { dreamcatcher: 0, wolf: 1, seer: 4 }],
    ['shelter wolf target', { dreamcatcher: 1, wolf: 1, seer: 4 }],
    ['skip', { dreamcatcher: null, wolf: 0, seer: 4 }],
    [
      'dreamcatcher poisoned',
      { dreamcatcher: 0, wolf: null, witch: { save: null, poison: 11 }, seer: 4 },
    ],
  ]),
  ...scenarios('eclipse wolf queen', ECLIPSE, [
    ['redirect seer', { eclipseWolfQueen: 4, wolf: 0, seer: 4 }],
    ['unaffected seer', { eclipseWolfQueen: 0, wolf: 1, seer: 4 }],
    ['redirect guard', { eclipseWolfQueen: 0, guard: 0, wolf: 0, seer: 4 }],
    [
      'redirect poison',
      { eclipseWolfQueen: 0, wolf: 1, witch: { save: null, poison: 0 }, seer: 4 },
    ],
    ['skip shelter', { eclipseWolfQueen: null, guard: 0, wolf: 0, seer: 4 }],
    ['wolf ignores shelter', { eclipseWolfQueen: 0, wolf: 0, seer: 4 }],
    [
      'antidote saves the sheltered victim',
      { eclipseWolfQueen: 0, wolf: 0, witch: { save: 0, poison: null }, seer: 4 },
    ],
    [
      'guard is turned back while the antidote saves the sheltered victim',
      { eclipseWolfQueen: 0, guard: 0, wolf: 0, witch: { save: 0, poison: null }, seer: 4 },
    ],
    [
      'sheltered guard guards himself and is also saved',
      { eclipseWolfQueen: 10, guard: 10, wolf: 10, witch: { save: 10, poison: null }, seer: 4 },
    ],
  ]),
  ...scenarios('gargoyle', GARGOYLE, [
    ['villager', { gargoyle: 0, wolf: 1, seer: 4 }],
    ['wolf', { gargoyle: 4, wolf: 0, seer: 5 }],
    ['seer', { gargoyle: 8, wolf: 0, seer: 4 }],
    ['hunter', { gargoyle: 10, wolf: 0, seer: 4 }],
    ['skip', { gargoyle: null, wolf: 0, seer: 4 }],
  ]),
  ...scenarios('guard', GUARD, [
    ['protect attack', { guard: 0, wolf: 0, seer: 4 }],
    ['protect another', { guard: 1, wolf: 0, seer: 4 }],
    ['skip', { guard: null, wolf: 2, seer: 4 }],
    [
      'guard and antidote conflict',
      { guard: 0, wolf: 0, witch: { save: 0, poison: null }, seer: 4 },
    ],
    [
      'guard another, antidote attack',
      { guard: 1, wolf: 0, witch: { save: 0, poison: null }, seer: 4 },
    ],
  ]),
  ...scenarios('magician', MAGICIAN, [
    ['check swapped villager', { magician: { targets: [0, 4] }, wolf: 1, seer: 0 }],
    ['check swapped wolf', { magician: { targets: [0, 4] }, wolf: 1, seer: 4 }],
    ['skip swap', { magician: null, wolf: 0, seer: 4 }],
    ['swapped wolf attack', { magician: { targets: [0, 4] }, wolf: 0, seer: 1 }],
    [
      'swapped poison',
      { magician: { targets: [0, 4] }, wolf: null, witch: { save: null, poison: 4 }, seer: 1 },
    ],
    [
      'both swapped seats die',
      { magician: { targets: [0, 4] }, wolf: 0, witch: { save: null, poison: 4 }, seer: 1 },
    ],
    ['swap wolf king', { magician: { targets: [2, 7] }, wolf: 0, seer: 2 }],
  ]),
  ...scenarios('mirror and drunk seers', MIRROR, [
    ['mirror checks during a complete night', { wolf: 1, seer: 0, mirrorSeer: 0, guard: 0 }],
    ['mirror checks a villager', { wolf: 1, mirrorSeer: 0 }],
    ['mirror checks a wolf', { wolf: 1, mirrorSeer: 3 }],
    ['seer and mirror check a wolf', { wolf: 1, seer: 3, mirrorSeer: 3 }],
  ]),
  ...scenarios('mirror and drunk seers', DRUNK, [
    [
      'drunk checks during a complete night',
      { wolf: 1, seer: 0, mirrorSeer: 0, drunkSeer: 0, guard: 0 },
    ],
  ]),
  {
    name: 'drunk seer: random result is correct',
    roles: DRUNK,
    choices: { wolf: 1, drunkSeer: 0 },
    randomSeed: 'seed-1',
  },
  {
    name: 'drunk seer: random result is inverted',
    roles: DRUNK,
    choices: { wolf: 1, drunkSeer: 0 },
    randomSeed: 'seed-2',
  },
  ...scenarios('psychic', PSYCHIC, [
    ['villager', { wolf: 1, psychic: 0 }],
    ['wolf', { wolf: 0, psychic: 4 }],
    ['wolf robot', { wolf: 0, psychic: 7 }],
    ['skip', { wolf: 0, psychic: null }],
    ['guard', { guard: 0, wolf: 1, psychic: 11 }],
    ['witch', { wolf: 0, psychic: 9 }],
  ]),
  ...scenarios('pure white and wolf witch', PURE_WHITE, [
    ['pure white checks villager', { pureWhite: 0, wolf: 1, guard: 2, wolfWitch: 3 }],
    ['pure white checks wolf', { pureWhite: 4, wolf: 0, guard: 1, wolfWitch: 2 }],
    ['pure white checks wolf witch', { pureWhite: 7, wolf: 0, guard: 1, wolfWitch: 2 }],
    ['pure white checks witch', { pureWhite: 9, wolf: 0, guard: 1, wolfWitch: 2 }],
    ['pure white skips', { pureWhite: null, wolf: 0, guard: 1, wolfWitch: 2 }],
    ['wolf witch checks villager', { wolfWitch: 0, wolf: 1, guard: 2, pureWhite: 3 }],
    ['wolf witch checks pure white', { wolfWitch: 11, wolf: 0, guard: 1, pureWhite: 2 }],
    ['wolf witch checks guard', { wolfWitch: 8, wolf: 0, guard: 1, pureWhite: 2 }],
    ['wolf witch skips', { wolfWitch: null, wolf: 0, guard: 1, pureWhite: 2 }],
  ]),
  ...scenarios('seed wolf', SEED, [
    [
      'convert seer and discard action',
      { guard: 0, wolf: 8, seedWolf: { confirmed: true }, seer: 4 },
    ],
    ['guard blocks infection', { guard: 8, wolf: 8, seedWolf: { confirmed: true }, seer: 4 }],
    [
      'wolves attack a wolf and nothing can be infected',
      { guard: 0, wolf: 5, seedWolf: null, seer: 0 },
    ],
    ['seer sees converted villager', { guard: 1, wolf: 0, seedWolf: { confirmed: true }, seer: 0 }],
    [
      'seer sees unconverted villager',
      { guard: 0, wolf: 0, seedWolf: { confirmed: true }, seer: 0 },
    ],
    [
      'infection preserves poison',
      {
        guard: 0,
        wolf: 8,
        seedWolf: { confirmed: true },
        witch: { save: null, poison: 8 },
        seer: 4,
      },
    ],
    ['infection skipped', { guard: 1, wolf: 0, seedWolf: { confirmed: false }, seer: 4 }],
    [
      'infected guard loses protection',
      { guard: 1, wolf: 11, seedWolf: { confirmed: true }, seer: 4 },
    ],
    [
      'infected witch loses poison',
      { wolf: 9, seedWolf: { confirmed: true }, witch: { save: null, poison: 0 }, seer: 4 },
    ],
  ]),
  ...scenarios('spirit knight', SPIRIT, [
    ['seer reflected', { wolf: 0, seer: 7 }],
    ['seer checks ordinary wolf', { wolf: 0, seer: 4 }],
    ['witch reflected', { wolf: null, witch: { save: null, poison: 7 }, seer: 4 }],
    ['witch poisons villager', { wolf: null, witch: { save: null, poison: 0 }, seer: 4 }],
    ['wolf attacks villager', { wolf: 0, seer: 1 }],
    ['seer checks villager', { wolf: 1, seer: 0 }],
    ['seer sees spirit knight', { wolf: 0, seer: 7 }],
    ['seer skips', { wolf: 0, seer: null }],
    ['guard protects seer', { guard: 8, wolf: 8, seer: 4 }],
  ]),
  ...scenarios('witch', MAGICIAN, [
    ['save attacked seat', { wolf: 0, witch: { save: 0, poison: null }, seer: 4 }],
    ['no save', { wolf: 1, seer: 4 }],
    ['poison villager', { wolf: null, witch: { save: null, poison: 2 }, seer: 4 }],
    ['poison wolf', { wolf: null, witch: { save: null, poison: 4 }, seer: 5 }],
    ['attacked witch skips', { wolf: 9, seer: 4 }],
    ['witch context and save', { wolf: 0, witch: { save: 0, poison: null }, seer: 4 }],
    ['only attacked target saved', { wolf: 0, witch: { save: 0, poison: null }, seer: 4 }],
    ['skip antidote', { wolf: 0, seer: 4 }],
  ]),
  ...scenarios('wolf queen', QUEEN, [
    ['charm villager', { wolf: 1, wolfQueen: 0, seer: 4 }],
    ['charm seer', { wolf: 0, wolfQueen: 8, seer: 4 }],
    ['skip charm', { wolf: 0, wolfQueen: null, seer: 4 }],
    ['charmed target attacked', { wolf: 0, wolfQueen: 0, seer: 4 }],
    [
      'poisoned queen links target',
      { wolf: null, wolfQueen: 0, witch: { save: null, poison: 7 }, seer: 4 },
    ],
    ['charm and attack different', { wolf: 1, wolfQueen: 0, seer: 4 }],
  ]),
  ...scenarios('scarlet wolf king', SCARLET, [
    ['marks guarded and checked target', { guard: 0, wolf: 1, scarletWolfKing: 0, seer: 0 }],
    ['marks itself', { wolf: 7, scarletWolfKing: 7, seer: 7 }],
    ['marked target is attacked', { wolf: 0, scarletWolfKing: 0, seer: 4 }],
    ['dead wolf king links marked target', { wolf: 7, scarletWolfKing: 0, seer: 4 }],
    [
      'antidote saves wolf king',
      { wolf: 7, scarletWolfKing: 0, witch: { save: 7, poison: null }, seer: 4 },
    ],
    [
      'poison kills wolf king',
      { wolf: null, scarletWolfKing: 0, witch: { save: null, poison: 7 }, seer: 4 },
    ],
    [
      'poison kills marked target',
      { wolf: null, scarletWolfKing: 0, witch: { save: null, poison: 0 }, seer: 4 },
    ],
  ]),
  ...scenarios('scarlet wolf king with magician', SCARLET_SWAP, [
    [
      'marks swapped landing',
      { magician: { targets: [0, 1] }, wolf: null, scarletWolfKing: 0, seer: 4 },
    ],
  ]),
  ...scenarios('scarlet wolf king feared', SCARLET_LOCK, [
    [
      'fear blocks mark and link',
      { nightmare: 7, wolf: null, witch: { save: null, poison: 7 }, seer: 4 },
    ],
  ]),
  ...scenarios('scarlet wolf king with shelter', SCARLET_SHELTER, [
    ['link bypasses shelter', { eclipseWolfQueen: 0, wolf: 7, scarletWolfKing: 0, seer: 4 }],
  ]),
  ...scenarios('scarlet wolf king with masked man', SCARLET_MASKED, [
    ['link reaches delayed-death role', { wolf: 7, scarletWolfKing: 10, seer: 4 }],
  ]),
  ...scenarios('scarlet wolf king with cupid', SCARLET_COUPLE, [
    [
      'link continues through lovers',
      { cupid: { targets: [0, 1] }, wolf: 7, scarletWolfKing: 0, seer: 4 },
    ],
  ]),
  ...scenarios('scarlet wolf king without wolf pack', SCARLET_NO_PACK, [
    ['marks without a wolf attack', { scarletWolfKing: 5, seer: 0 }],
  ]),
  ...scenarios('scarlet wolf king with seed wolf', SCARLET_SEED, [
    [
      'bee hunter is converted',
      { wolf: 11, seedWolf: { confirmed: true }, scarletWolfKing: 0, seer: 7 },
    ],
  ]),
  ...scenarios('wolf robot psychic disguise', PSYCHIC, [
    ['learn villager', { wolfRobot: 0, wolf: 1, psychic: 7 }],
    ['learn wolf', { wolfRobot: 4, wolf: 1, psychic: 7 }],
    ['skip learning', { wolfRobot: null, wolf: 1, psychic: 7 }],
  ]),
  ...scenarios('wolf robot seer disguise', ROBOT_SEER, [
    ['learn the seer', { wolf: 1, wolfRobot: 8, seer: 7 }],
    ['learn villager', { wolfRobot: 0, wolf: 1, seer: 7 }],
    ['learn wolf', { wolfRobot: 4, wolf: 1, seer: 7 }],
    ['skip learning', { wolfRobot: null, wolf: 1, seer: 7 }],
    [
      'swapped robot and villager',
      { wolfRobot: 9, magician: { targets: [7, 0] }, wolf: 1, seer: 0 },
    ],
    ['swapped robot and wolf', { wolfRobot: 0, magician: { targets: [7, 4] }, wolf: 1, seer: 7 }],
  ]),
  ...scenarios('wolf robot hunter gate', ROBOT_HUNTER, [
    [
      'poison robot before learning hunter',
      { wolf: 0, witch: { save: null, poison: 7 }, wolfRobot: 3, seer: 4, psychic: 5 },
    ],
    ['learn hunter without poison', { wolf: 0, wolfRobot: 3, seer: 4, psychic: 5 }],
  ]),
  ...scenarios('wolf girl', GIRL, [
    ['confess villager', { wolfGirl: 0, guard: 8, seer: 0 }],
    ['confess guard', { wolfGirl: 11, guard: 8, seer: 4 }],
    ['confirm confession', { wolfGirl: 0, seer: 4, guard: 8 }],
  ]),
  ...scenarios('awakened gargoyle', AWAKENED, [
    ['convert adjacent villager after prior steps were skipped', { awakenedGargoyle: 3 }],
    ['convert and attack another', { awakenedGargoyle: 3, wolf: 0, seer: 5, guard: 1 }],
    ['confirm conversion', { awakenedGargoyle: 3, wolf: 0, seer: 4, guard: 1 }],
  ]),
  ...scenarios('nightmare', NIGHTMARE, [
    ['block wolf', { nightmare: 4, wolf: null, seer: 4 }],
    ['block itself', { nightmare: 7, wolf: null, seer: 4 }],
    ['block villager', { nightmare: 0, wolf: 1, seer: 4 }],
    ['block guard', { nightmare: 11, wolf: 0, seer: 4 }],
    ['block seer', { nightmare: 8, wolf: 0, seer: null }],
    ['block witch', { nightmare: 9, wolf: 0, seer: 4 }],
    // The feared witch must see the same hand whether or not anybody was attacked.
    ['block witch when the wolves give up the attack', { nightmare: 9, wolf: null, seer: 4 }],
    ['skip fear and attack normally', { nightmare: null, wolf: 0, seer: 4 }],
  ]),
  ...scenarios('piper', PIPER, [['hypnotize two seats', { piper: { targets: [3, 5] } }]]),
  ...scenarios('shadow and avenger', SHADOW, [
    ['mimic wolf', { slacker: 3, shadow: 5 }],
    ['bond with avenger', { slacker: 3, shadow: 1 }],
  ]),
  ...scenarios('silence elders', ELDERS, [
    ['silence and reach voting ban', { silenceElder: 3 }],
    ['silence and ban', { silenceElder: 3, votebanElder: 4 }],
    ['ban only, nobody is silenced', { votebanElder: 4 }],
  ]),
  ...scenarios('step coverage', STEP_COVERAGE, [
    ['idols and role steps', { slacker: 0, wildChild: 0 }],
  ]),
  ...scenarios('step coverage', POISONER_COVERAGE, [
    ['crow curse with poisoner override', { crow: 1 }],
  ]),
  ...scenarios('hidden wolf', HIDDEN_WOLF_NIGHTMARE, [
    ['nightmare fears the hidden wolf', { nightmare: 7, wolf: 0, seer: 4 }],
  ]),
  ...scenarios('hidden wolf', HIDDEN_WOLF_GIRL, [
    ['wolf girl confesses the hidden wolf', { wolfGirl: 7, wolf: 0, seer: 4 }],
  ]),
  ...scenarios('hidden wolf', HIDDEN_WOLF_AWAKENED, [
    ['awakened gargoyle converts the hidden wolf', { awakenedGargoyle: 7, wolf: 0, seer: 4 }],
  ]),
  ...scenarios('wolf girl', WOLF_GIRL_MIRROR, [
    ['confesses the mirror seer', { wolfGirl: 9, wolf: 0, seer: 4, mirrorSeer: 4 }],
  ]),
  ...scenarios('seed wolf', SEED, [
    [
      'witch saves the infected seer',
      { wolf: 8, seedWolf: { confirmed: true }, witch: { save: 8, poison: null }, seer: 4 },
    ],
  ]),
  {
    name: 'seed wolf: infected witch saves herself when the room allows it',
    roles: SEED,
    choices: { wolf: 9, seedWolf: { confirmed: true }, witch: { save: 9, poison: null }, seer: 4 },
    witchCanSelfHeal: true,
  },
  {
    name: 'seed wolf: infected witch who poisons instead is converted and the poison is void',
    roles: SEED,
    choices: { wolf: 9, seedWolf: { confirmed: true }, witch: { save: null, poison: 0 }, seer: 4 },
    witchCanSelfHeal: true,
  },
  ...scenarios('seed wolf', SEED_MAGICIAN, [
    [
      'converted magician keeps the swap',
      { magician: { targets: [0, 4] }, wolf: 10, seedWolf: { confirmed: true }, seer: 0 },
    ],
  ]),
  ...scenarios('cupid', SEED_CUPID, [
    [
      'wolves disagree and the attack is dropped',
      { cupid: { targets: [0, 1] }, wolf: { votesBySeat: { 4: 2, 5: 2, 6: 3, 7: 3 } }, seer: 4 },
    ],
  ]),
  ...scenarios('seed wolf', SEED_CUPID, [
    [
      'converted cupid keeps the lovers',
      {
        cupid: { targets: [0, 1] },
        wolf: 10,
        seedWolf: { confirmed: true },
        witch: { save: null, poison: 0 },
        seer: 4,
      },
    ],
  ]),
  ...scenarios('seed wolf', SEED_HUNTER, [
    ['converted hunter cannot view the skill status', { wolf: 10, seedWolf: { confirmed: true } }],
  ]),
  ...scenarios('seed wolf', SEED_WOLF_SIDE, [
    [
      'later steps treat the convert as a wolf without marking the seat',
      { wolf: 0, seedWolf: { confirmed: true }, wolfRobot: 0, wolfWitch: 0, seer: 0 },
    ],
  ]),
  ...scenarios('unseen wolf', AWAKENED_WOLF_ROBOT, [
    [
      'awakened gargoyle picks the wolf robot and converts nobody',
      { awakenedGargoyle: 7, wolf: 0, seer: 4 },
    ],
  ]),
  ...scenarios('masked man', MASKED_DREAM, [
    ['wounded by the wolf attack', { wolf: 10, seer: 4 }],
    ['wounded by poison', { wolf: 0, witch: { save: null, poison: 10 }, seer: 4 }],
    ['wounded when the dreamcatcher who dreamed him dies', { dreamcatcher: 10, wolf: 11, seer: 4 }],
    ['saved by the antidote and not wounded', { wolf: 10, witch: { save: 10, poison: null } }],
    ['untouched', { wolf: 0, seer: 4 }],
  ]),
  ...scenarios('masked man', MASKED_CUPID, [
    [
      'dies with his lover because a lover link does not wound',
      { cupid: { targets: [0, 10] }, wolf: 0, seer: 4 },
    ],
    [
      'wounded lover does not take his partner with him tonight',
      { cupid: { targets: [0, 10] }, wolf: 10, seer: 4 },
    ],
  ]),
  ...scenarios('masked man', MASKED_QUEEN, [
    [
      'dies when the charming wolf queen dies',
      { wolfQueen: 10, wolf: 0, witch: { save: null, poison: 7 }, seer: 4 },
    ],
  ]),
  ...WILD_CHILD_CASES,
];
