const room = [
  'rooms',
  'layout',
  'viewports',
  'menus',
  'stages',
  'decrypto',
  'components',
  'journeys',
  'interactions',
];
const dialogs = [...room, 'rules', 'admin'];
const local = {
  admin: ['admin', 'journeys'],
  home: ['journeys', 'interactions', 'viewports', 'layout', 'components', 'menus'],
  settings: ['journeys', 'interactions', 'viewports', 'components', 'rules', 'layout'],
  gacha: ['journeys', 'rooms', 'components', 'interactions'],
  encyclopedia: ['rules', 'interactions', 'components', 'journeys'],
  drawing: ['layout', 'viewports', 'rooms', 'stages', 'menus', 'interactions'],
};
const games = {
  avalon: ['rooms', 'layout', 'viewports', 'menus', 'stages', 'rules'],
  decrypto: ['decrypto', 'interactions', 'menus', 'components', 'stages'],
  drawbluff: ['stages', 'viewports'],
  drawguess: ['rooms', 'layout', 'viewports', 'menus'],
  fibking: ['menus', 'rules', 'viewports'],
  forehead: ['menus', 'components', 'stages'],
  pictionary: ['stages', 'viewports', 'menus', 'interactions'],
  secrethitler: ['layout', 'menus', 'rooms', 'rules', 'viewports'],
  spotmatch: ['menus', 'rooms', 'interactions', 'components'],
  storyrelay: ['menus', 'stages'],
  toolbox: ['menus', 'rules'],
  undercover: ['menus', 'rooms', 'rules', 'viewports'],
  werewolf: [...room, 'rules'],
};

/** Cover whole spec files (including all their browser projects), never infer tags from test titles. */
export function visualImpact(changes, inventory) {
  const targets = new Set();
  const journeys = new Set();
  let full = false;
  const cover = (names) => names.forEach((name) => targets.add(`e2e/visual/${name}.spec.ts`));
  const exercise = (...names) => names.forEach((name) => journeys.add(`e2e/specs/${name}.spec.ts`));
  for (const file of changes) {
    if (
      /^(?:[^/]+\.md|(?:docs|\.agents|\.github)\/.*\.md|(?:packages\/[^/]+|e2e)\/AGENTS\.md)$/.test(
        file,
      ) ||
      /^(?:contracts\/.*\.test\.ts|scripts\/.*\.test\.mjs|packages\/api-worker\/src\/platform\/observability\/.*\.ts)$/.test(
        file,
      ) ||
      /^packages\/[^/]+\/src\/.*(?:__tests__\/|\.test\.)/.test(file)
    )
      continue;
    if (/^e2e\/specs\/[\w-]+\.spec\.ts$/.test(file)) {
      if (inventory.includes(file)) journeys.add(file);
      continue;
    }
    if (/^e2e\/visual\/[\w-]+\.spec\.ts$/.test(file)) {
      targets.add(file);
      continue;
    }
    const game = /^packages\/(?:web|game-engine)\/src\/games\/([\w-]+)\//.exec(file)?.[1];
    const area = /^packages\/web\/src\/(?:routes|features)\/([\w-]+)\//.exec(file)?.[1];
    if (game && Object.hasOwn(games, game)) {
      cover([...games[game], 'journeys', 'components']);
      if (game === 'werewolf')
        exercise(
          'werewolf-config',
          'werewolf-seating',
          'werewolf-night-flow',
          'werewolf-sheriff-election',
        );
      else exercise(game);
      if (game === 'fibking') exercise('fibking-responsive');
    } else if (area && Object.hasOwn(local, area)) {
      cover(local[area]);
      if (area === 'drawing') exercise('drawbluff', 'drawguess', 'pictionary');
      else if (area !== 'admin') exercise('app-home');
    } else if (
      area === 'room' ||
      /^e2e\/visual\/room(?:Flows|Scene|-fixtures)\.ts$/.test(file) ||
      /^packages\/web\/src\/components\/(?:Seat|Avatar|Layout|scrollEdge|pinnedEndRow)/.test(file)
    ) {
      cover(room);
      exercise('werewolf-seating', 'avalon', 'playground');
    } else if (/^packages\/web\/src\/components\/.*(?:dialog|sheet|overlay|modal)/i.test(file)) {
      cover(dialogs);
      exercise('app-entry-flow', 'avalon', 'playground');
    } else if (file === 'e2e/helpers/reachability.ts' || file === 'e2e/helpers/mobileQuality.ts') {
      if (file.endsWith('/reachability.ts')) cover(['layout', 'viewports']);
      exercise('playground');
    } else {
      full = true;
    }
  }
  if (full && !journeys.size) exercise('playground');
  const specs = inventory.filter((file) => file.startsWith('e2e/visual/'));
  if ([...targets].some((file) => !specs.includes(file))) full = true;
  return {
    scope: full ? 'full' : targets.size ? 'targeted' : 'skip',
    specs: full ? specs : [...targets].sort(),
    journeys: [...journeys].sort(),
  };
}
