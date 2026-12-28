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
  appearance: ['journeys', 'rules', 'viewports', 'components'],
  unlocks: ['journeys', 'rules', 'viewports', 'components'],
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
    } else if (file.startsWith('packages/web/src/components/nameStyles/')) {
      cover([...room, ...local.appearance, 'rules', 'admin']);
      preview('*');
      exercise('app-home');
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

/** Manual preview areas share the local impact rules; a spec is an explicit whole-file request. */
export function visualSelection(mode, target, changes, inventory) {
  const specs = inventory.filter((file) => /^e2e\/visual\/[\w-]+\.spec\.ts$/.test(file)).sort();
  if (!specs.length) throw new Error('Missing visual spec inventory');
  if (mode !== 'Target' && target) throw new Error('Only Target accepts a target');
  if (mode === 'Full') return { scope: 'full', specs, owners: [] };
  if (mode === 'Target') {
    if (Object.hasOwn(games, target)) changes = [`packages/web/src/games/${target}/`];
    else if (Object.hasOwn(local, target) || target === 'room')
      changes = [`packages/web/src/routes/${target}/`];
    else if (target === 'collection') changes = ['packages/web/src/routes/unlocks/'];
    else if (specs.includes(`e2e/visual/${target}.spec.ts`))
      return { scope: 'targeted', specs: [`e2e/visual/${target}.spec.ts`], owners: [] };
    else throw new Error('Unsupported visual target');
  } else if (mode !== 'Auto') throw new Error('Unsupported visual mode');
  const impact = visualImpact(changes, inventory);
  const owners = new Set();
  for (const file of changes) {
    if (visualImpact([file], inventory).scope === 'skip') continue;
    const game = /^packages\/(?:web|game-engine)\/src\/games\/([\w-]+)\//.exec(file)?.[1];
    if (!game || !Object.hasOwn(games, game)) {
      owners.clear();
      break;
    }
    owners.add(game);
  }
  return {
    scope: impact.scope,
    specs: impact.specs,
    owners: impact.scope === 'full' ? [] : [...owners].sort(),
  };
}

/** An unowned or ambiguous scene prevents narrowing its entire spec. */
export function selectScenes({ specs, owners }, tests) {
  const selected = [];
  for (const file of specs) {
    const scenes = tests.filter((test) => test.file === file);
    if (!scenes.length) throw new Error(`Missing visual tests: ${file}`);
    const narrow = owners.length && scenes.every(({ owner }) => Object.hasOwn(games, owner));
    const matches = narrow ? scenes.filter(({ owner }) => owners.includes(owner)) : scenes;
    selected.push(...(matches.length ? matches : scenes));
  }
  return selected;
}
