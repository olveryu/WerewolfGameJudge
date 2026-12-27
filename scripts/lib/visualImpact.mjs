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
  const retiredJourneys = new Set();
  const uncoveredGames = new Set();
  const groups = new Set();
  const preview = (...names) => {
    journeys.add('e2e/specs/playground.spec.ts');
    for (const name of names) groups.add(name);
  };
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
      /^packages\/[^/]+\/src\/.*\.test\.[cm]?[jt]sx?$/.test(file)
    )
      continue;
    if (/^e2e\/specs\/[\w-]+\.spec\.ts$/.test(file)) {
      if (!inventory.includes(file)) retiredJourneys.add(file);
      else if (file === 'e2e/specs/playground.spec.ts') preview('*');
      else journeys.add(file);
      continue;
    }
    if (/^e2e\/visual\/[\w-]+\.spec\.ts$/.test(file)) {
      targets.add(file);
      continue;
    }
    // Preview and visual fixtures import helpers under __tests__; only test entries are inert.
    const game = /^packages\/(?:web|game-engine)\/src\/games\/([\w-]+)\//.exec(file)?.[1];
    const area = /^packages\/web\/src\/(?:routes|features)\/([\w-]+)\//.exec(file)?.[1];
    if (game && Object.hasOwn(games, game)) {
      preview(game, 'ui-home');
      if (game === 'werewolf') preview('ui-roles');
      if (game === 'toolbox') preview('toolbox-independent');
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
    } else if (game) {
      full = true;
      if (inventory.includes(`e2e/specs/${game}.spec.ts`)) exercise(game);
      else if (inventory.includes(`e2e/specs/${game}.spec.ts.tmpl`)) uncoveredGames.add(game);
    } else if (area && Object.hasOwn(local, area)) {
      cover(local[area]);
      if (area === 'drawing') preview('drawbluff', 'drawguess', 'pictionary');
      else preview(area === 'admin' ? 'ui-admin' : 'ui-home');
      if (area === 'drawing') exercise('drawbluff', 'drawguess', 'pictionary');
      else if (area !== 'admin') exercise('app-home');
    } else if (
      area === 'room' ||
      /^e2e\/visual\/room(?:Flows|Scene|-fixtures)\.ts$/.test(file) ||
      /^packages\/web\/src\/components\/(?:Seat|Avatar|Layout|scrollEdge|pinnedEndRow)/.test(file)
    ) {
      cover(room);
      exercise('werewolf-seating', 'avalon');
      preview('werewolf', 'avalon', 'storyrelay', 'ui-components');
    } else if (/^packages\/web\/src\/components\/.*(?:dialog|sheet|overlay|modal)/i.test(file)) {
      cover(dialogs);
      exercise('app-entry-flow', 'avalon');
      preview('ui-components', 'ui-home', 'ui-admin', 'avalon');
    } else if (file === 'e2e/helpers/reachability.ts' || file === 'e2e/helpers/mobileQuality.ts') {
      if (file.endsWith('/reachability.ts')) cover(['layout', 'viewports']);
      preview('*');
    } else {
      full = true;
    }
  }
  const specs = inventory.filter((file) => file.startsWith('e2e/visual/'));
  if ([...targets].some((file) => !specs.includes(file))) full = true;
  if (full) preview('*');
  const missingJourneys = [...journeys].filter((file) => !inventory.includes(file)).sort();
  for (const file of missingJourneys) {
    journeys.delete(file);
    retiredJourneys.delete(file);
  }
  return {
    groups: groups.has('*') ? ['*'] : [...groups].sort(),
    scope: full ? 'full' : targets.size ? 'targeted' : 'skip',
    specs: full ? specs : [...targets].sort(),
    journeys: [...journeys].sort(),
    ...(uncoveredGames.size ? { uncoveredGames: [...uncoveredGames].sort() } : {}),
    ...(missingJourneys.length ? { missingJourneys } : {}),
    ...(retiredJourneys.size ? { retiredJourneys: [...retiredJourneys].sort() } : {}),
  };
}
