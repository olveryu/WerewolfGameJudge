/**
 * Anchored insertions into the shared registration files.
 *
 * Every edit is a pure function from file content to file content. Each
 * one fails loudly when its anchor is missing or ambiguous, so a future
 * refactor of a shared file breaks the generator instead of silently
 * producing a half-registered game. The generator verifies every edit
 * before writing anything.
 */

import { createHash } from 'node:crypto';

function fail(file, detail) {
  // No "new-game" brand here: the CLI catch adds the single
  // `new-game: ` prefix to every failure it reports.
  throw new Error(`edit failed for ${file}: ${detail}`);
}

/**
 * Insert single-line import statements into a file's import region at
 * the position simple-import-sort would put them: among the existing
 * statements whose module specifier matches `specifierPattern`, ordered
 * by specifier. Existing statements may span several lines.
 */
function insertImportsSorted(file, content, candidateLines, specifierPattern) {
  const lines = content.split('\n');
  const statements = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^import /.test(lines[index])) continue;
    let end = index;
    while (!lines[end].endsWith(';')) end += 1;
    const text = lines.slice(index, end + 1).join('\n');
    const specifier = /from '([^']+)'/.exec(text)?.[1] ?? '';
    statements.push({ start: index, end, specifier });
    index = end;
  }
  const considered = statements.filter((statement) => specifierPattern.test(statement.specifier));
  if (considered.length === 0) fail(file, 'no matching import statements to sort against.');
  let result = lines;
  for (const candidate of candidateLines) {
    const specifier = /from '([^']+)'/.exec(candidate)?.[1] ?? '';
    const before = considered.find((statement) => statement.specifier > specifier);
    const insertAt =
      before !== undefined ? before.start : considered[considered.length - 1].end + 1;
    result = [...result.slice(0, insertAt), candidate, ...result.slice(insertAt)];
    for (const statement of considered) {
      if (statement.start >= insertAt) {
        statement.start += 1;
        statement.end += 1;
      }
    }
    considered.push({ start: insertAt, end: insertAt, specifier });
    considered.sort((a, b) => a.start - b.start);
  }
  return result.join('\n');
}

function replaceOnce(file, content, pattern, replacement) {
  const matches = content.match(
    new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`),
  );
  if (matches === null || matches.length !== 1) {
    fail(
      file,
      `anchor ${pattern} matched ${matches === null ? 0 : matches.length} times, expected exactly 1.`,
    );
  }
  return content.replace(pattern, replacement);
}

/** Register narrated nights without generating or approving their first baseline. */
export function editNightCatalogueRegistry(content, { gameId, capabilities }) {
  if (!capabilities.nightPhase) return content;
  const file = 'scripts/lib/catalogues/registry.mjs';
  if (content.includes(`id: '${gameId}-night'`)) fail(file, 'catalogue already registered.');
  const entry = [
    '  {',
    `    id: '${gameId}-night',`,
    `    title: '${gameId} 夜晚',`,
    "    packageName: '@game-judge/game-engine',",
    `    test: 'src/games/${gameId}/__tests__/nightCatalogue.integration.test.ts',`,
    `    baseline: 'packages/game-engine/src/games/${gameId}/__tests__/__snapshots__/night-steps.catalogue.txt',`,
    '  },',
  ].join('\n');
  return replaceOnce(file, content, /\n\];/, `\n${entry}\n];`);
}

/** Append the catalogue's owning location to the unified documentation entrypoint. */
export function editNightCatalogueIndex(content, { gameId, capabilities }) {
  if (!capabilities.nightPhase) return content;
  const file = 'docs/catalogues/README.md';
  if (content.includes(`\`${gameId}-night\``)) fail(file, 'catalogue already indexed.');
  const row = `| ${gameId} 夜晚（待实现与批准） | [清单](../../packages/game-engine/src/games/${gameId}/__tests__/__snapshots__/night-steps.catalogue.txt) | \`${gameId}-night\` |\n`;
  return replaceOnce(
    file,
    content,
    /<!-- catalogue-index:end -->/,
    `${row}<!-- catalogue-index:end -->`,
  );
}

/** Append the game id to the canonical GAME_TYPES list (order is welded to the registry). */
export function editGameTypes(content, { gameId }) {
  const file = 'gameTypes.ts';
  if (content.includes(`'${gameId}'`)) fail(file, `'${gameId}' is already registered.`);
  return replaceOnce(
    file,
    content,
    /(export const GAME_TYPES = \[[\s\S]*?)(\] as const;)/,
    (_match, head, tail) => `${head}  '${gameId}',\n${tail}`,
  );
}

/** Append shared facts only; deployment wiring belongs to the Worker. */
export function editRegistry(content, { gameId, production, rewards }) {
  const file = 'games/registry.ts';
  if (content.includes(`gameType: '${gameId}'`)) fail(file, `'${gameId}' is already registered.`);
  const entry = [
    `  ${gameId}: {`,
    `    gameType: '${gameId}',`,
    `    isProduction: ${production},`,
    `    hasAssistant: false,`,
    rewards === null
      ? `    rewards: { policy: 'none' },`
      : `    rewards: { policy: 'flat', ...GAME_COMPLETION_REWARDS.${gameId} },`,
    `  },`,
    '',
  ].join('\n');
  return replaceOnce(
    file,
    content,
    /(\n\} as const satisfies \{ readonly \[TGameType in GameType\]: GameRegistration<TGameType> \};)/,
    (_match, tail) => `\n${entry}${tail.trimStart()}`,
  );
}

/** No HTTP routes or workflow until the corresponding implementations land. */
export function editWorkerRegistry(content, { gameId }) {
  const file = 'packages/api-worker/src/games/registry.ts';
  if (content.includes(`\n  ${gameId}: {`)) fail(file, `'${gameId}' is already registered.`);
  const entry = [`  ${gameId}: {`, `    workerWorkflows: [],`, `    httpRoutes: [],`, `  },`].join(
    '\n',
  );
  return replaceOnce(
    file,
    content,
    /\n\} as const satisfies \{ readonly \[T in GameType\]: WorkerGameRegistration<T> \};/,
    (tail) => `\n${entry}${tail}`,
  );
}

/** An explicit --production selection updates both sides of the visibility contract. */
export function editProductionGameTypes(content, { gameId, production }) {
  if (!production) return content;
  const file = 'homeProductionFilter.contract.test.ts';
  if (content.includes(`'${gameId}'`)) fail(file, `'${gameId}' is already listed.`);
  return replaceOnce(
    file,
    content,
    /(const PRODUCTION_GAME_TYPES = \[[\s\S]*?)(\] as const;)/,
    (_match, head, tail) => `${head}  '${gameId}',\n${tail}`,
  );
}

/** Register the generated design in the documentation's single game index. */
export function editDesignDocIndex(content, { gameId, home }) {
  const file = 'docs/README.md';
  const target = `${gameId}-game-design.md`;
  if (content.includes(`](${target})`)) fail(file, `${target} is already indexed.`);
  const displayName = home.displayName.replaceAll('|', '\\|');
  return replaceOnce(
    file,
    content,
    /(\n## 2\.[^\n]*\n[\s\S]*?)(\n## 3\.)/,
    (_match, section, next) =>
      `${section.trimEnd()}\n| [${target}](${target}) | \`${gameId}\` | ${displayName} |\n${next}`,
  );
}

/** Register the generated deadline assembly in the exhaustive protocol contract. */
export function editExpectedPhaseDeadlineVariants(content, { gameId, capabilities }) {
  const file = 'phaseDeadlineVariants.contract.test.ts';
  if (content.includes(`  ${gameId}: {`)) fail(file, `'${gameId}' is already registered.`);
  const entry = capabilities.stageDeadline
    ? `  ${gameId}: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: 'sequence+deadline',
      lateSubmission: 'noSurface',
    },
  },
`
    : `  ${gameId}: { adoption: 'outOfDomain', domain: 'noStageDeadline' },\n`;
  return replaceOnce(
    file,
    content,
    /(const EXPECTED_PHASE_DEADLINE_VARIANTS:[\s\S]*?\n)(\};)/,
    (_match, head, tail) => `${head}${entry}${tail}`,
  );
}

/** Add the flat completion-reward parameter row referenced by the registry entry; rewards=none has none. */
export function editCompletionRewards(content, { gameId, rewards }) {
  if (rewards === null) return content;
  const file = 'product/rewards/earnings.ts';
  if (new RegExp(`^  ${gameId}:`, 'm').test(content))
    fail(file, `'${gameId}' already has a reward row.`);
  return replaceOnce(
    file,
    content,
    /(export const GAME_COMPLETION_REWARDS = \{[\s\S]*?)(\n\} as const;)/,
    (_match, head, tail) =>
      `${head}\n  // TODO(new-game): confirm the completion reward amounts for ${gameId}.\n  ${gameId}: { xpEarned: ${rewards.xpEarned}, dailyCompletionTarget: ${rewards.dailyCompletionTarget} },${tail}`,
  );
}

/** Add the `./games/<id>/public` subpath export to the engine package.json. */
export function editEnginePackageJson(content, { gameId }) {
  const file = 'game-engine/package.json';
  if (content.includes(`"./games/${gameId}/public"`))
    fail(file, `export for '${gameId}' already exists.`);
  const blockPattern = /\n( +)"\.\/games\/[a-z0-9]+\/public": \{\n(?:.*\n)*?\1\},/g;
  const matches = [...content.matchAll(blockPattern)];
  if (matches.length === 0) fail(file, 'no existing ./games/*/public export block found.');
  const last = matches[matches.length - 1];
  const indent = last[1];
  const block = [
    '',
    `${indent}"./games/${gameId}/public": {`,
    `${indent}  "types": "./src/games/${gameId}/public.ts",`,
    `${indent}  "default": "./dist/games/${gameId}/public.js"`,
    `${indent}},`,
  ].join('\n');
  const insertAt = last.index + last[0].length;
  return `${content.slice(0, insertAt)}${block}${content.slice(insertAt)}`;
}

/** Insert the export path into EXPECTED_PACKAGE_EXPORTS after the last game public export. */
export function editExpectedPackageExports(content, { gameId }) {
  const file = 'platform/__tests__/architecture.contract.test.ts';
  const entry = `'./games/${gameId}/public'`;
  if (content.includes(entry)) fail(file, `${entry} is already expected.`);
  const linePattern = /\n( +)'\.\/games\/[a-z0-9]+\/public',/g;
  const matches = [...content.matchAll(linePattern)];
  if (matches.length === 0) fail(file, 'no existing game public export line found.');
  const last = matches[matches.length - 1];
  const insertAt = last.index + last[0].length;
  return `${content.slice(0, insertAt)}\n${last[1]}${entry},${content.slice(insertAt)}`;
}

/** Insert the game directory into the skeleton contract's sorted catalog list. */
export function editEngineSkeletonContract(content, { gameId }) {
  const file = 'platform/__tests__/engineSkeleton.contract.test.ts';
  const blockPattern = /(expect\(gameTypes\)\.toEqual\(\[)([\s\S]*?)(\]\);)/g;
  const blocks = [...content.matchAll(blockPattern)];
  if (blocks.length !== 1)
    fail(file, `gameTypes expectation block matched ${blocks.length} times, expected exactly 1.`);
  const block = blocks[0];
  if (block[2].includes(`'${gameId}'`)) fail(file, `'${gameId}' is already listed.`);
  const lines = block[2].split('\n').filter((line) => line.trim().length > 0);
  for (const line of lines) {
    if (!/^\s*'[a-z0-9]+',$/.test(line))
      fail(file, `unexpected line inside the gameTypes expectation block: ${line.trim()}`);
  }
  lines.push(`      '${gameId}',`);
  lines.sort((a, b) => a.trim().localeCompare(b.trim()));
  return content.replace(
    /(expect\(gameTypes\)\.toEqual\(\[)([\s\S]*?)(\]\);)/,
    (_m, head, _body, tail) => `${head}\n${lines.join('\n')}\n    ${tail}`,
  );
}

/** Append the verified capability row for the new game to EXPECTED_CAPABILITIES. */
export function editExpectedCapabilities(content, { gameId, capabilities }) {
  const file = 'platform/engine/__tests__/capabilities.contract.test.ts';
  if (new RegExp(`^  ${gameId}: \\{`, 'm').test(content))
    fail(file, `'${gameId}' already has a capability row.`);
  const keys = [
    'nightPhase',
    'botsAndTakeover',
    'identityViewing',
    'revealAnimation',
    'stageDeadline',
    'audioOrchestration',
    'wordLibrary',
    'gallery',
    'hostConfig',
    'botBulkViewing',
  ];
  const row = [
    `  ${gameId}: {`,
    ...keys.map((key) => `    ${key}: ${capabilities[key]},`),
    `  },`,
    '',
  ].join('\n');
  const tablePattern =
    /(const EXPECTED_CAPABILITIES: Readonly<Record<GameType, GameEngineCapabilities>> = \{[\s\S]*?)(\n\};)/;
  return replaceOnce(
    file,
    content,
    tablePattern,
    (_m, head, tail) => `${head}\n${row}${tail.trimStart()}`,
  );
}

/**
 * Extend the platform engine contracts test: its hand-written catalog
 * literals are exhaustive over GameType, so the new engine joins the
 * import block (path-sorted) and every complete literal (after the
 * avalon entry). The intentionally incomplete negative-case literal
 * keeps lacking keys — its @ts-expect-error semantics are unchanged.
 */
export function editEngineContractsTest(content, { gameId, camel }) {
  const file = 'platform/engine/__tests__/contracts.test.ts';
  if (content.includes(`games/${gameId}/engine'`)) fail(file, `'${gameId}' is already covered.`);
  const importLine = `import { ${camel}Engine } from '../../../games/${gameId}/engine';`;
  const blockPattern =
    /(?:^import \{ \w+Engine \} from '\.\.\/\.\.\/\.\.\/games\/[a-z0-9]+\/engine';\n)+/m;
  const block = blockPattern.exec(content);
  if (block === null) fail(file, 'no game engine import block found.');
  const lines = block[0].trimEnd().split('\n');
  lines.push(importLine);
  // Sort by module specifier, not by line text: several shipped engines
  // bind names that differ from their paths (drawGuessEngine lives at
  // ./drawguess, fibEngine at ./fibking), and simple-import-sort orders
  // by specifier.
  const specifierOf = (line) => /from '([^']+)'/.exec(line)?.[1] ?? line;
  lines.sort((a, b) => specifierOf(a).localeCompare(specifierOf(b)));
  const withImport = content.replace(blockPattern, `${lines.join('\n')}\n`);
  const entryPattern = /^(\s*)avalon: avalonEngine,$/gm;
  const entries = [...withImport.matchAll(entryPattern)];
  if (entries.length < 4)
    fail(file, `expected at least 4 complete catalog literals, found ${entries.length}.`);
  return withImport.replace(
    entryPattern,
    (match, indent) => `${match}\n${indent}${gameId}: ${camel}Engine,`,
  );
}

/** Register the engine in the exhaustive engine catalog (key order is welded to the registry). */
export function editEngineCatalog(content, { gameId, camel, pascal }) {
  const file = 'games/catalog.ts';
  if (content.includes(`'./${gameId}/engine'`))
    fail(file, `'${gameId}' is already in the engine catalog.`);
  const withImport = insertImportsSorted(
    file,
    content,
    [`import { ${camel}Engine } from './${gameId}/engine';`],
    /^\.\/[a-z0-9]+\/engine$/,
  );
  return replaceOnce(
    file,
    withImport,
    /(export const GAME_ENGINE_CATALOG = defineGameEngineCatalog\(\{[\s\S]*?)(\}\);)/,
    (_m, head, tail) => `${head}  ${gameId}: ${camel}Engine,\n${tail}`,
  );
}

/** Register the Worker module in the exhaustive Worker catalog. */
export function editWorkerCatalog(content, { gameId, camel }) {
  const file = 'api-worker games/catalog.ts';
  if (content.includes(`'./${gameId}/module'`))
    fail(file, `'${gameId}' is already in the worker catalog.`);
  const withImport = insertImportsSorted(
    file,
    content,
    [`import { ${camel}WorkerModule } from './${gameId}/module';`],
    /^\.\/[a-z0-9]+\/module$/,
  );
  return replaceOnce(
    file,
    withImport,
    /(export const WORKER_GAME_CATALOG = defineWorkerGameCatalog\(GAME_ENGINE_CATALOG, \{[\s\S]*?)(\}\);)/,
    (_m, head, tail) =>
      `${head}  ${gameId}: registerWorkerGameModule(${camel}WorkerModule),\n${tail}`,
  );
}

/** Register the game's Home contribution in the exhaustive web client catalog. */
export function editClientCatalog(content, { gameId, camel, pascal, features }) {
  const file = 'packages/web/src/games/catalog.ts';
  if (content.includes(`'@/games/${gameId}/home'`))
    fail(file, `'${gameId}' is already in the client catalog.`);
  const hasStats = features.stats === 'enabled';
  const withImport = insertImportsSorted(
    file,
    content,
    [
      `import { ${camel}Home } from '@/games/${gameId}/home';`,
      ...(hasStats
        ? [
            `import { ${pascal}StatsPanel } from '@/games/${gameId}/components/${pascal}StatsPanel';`,
          ]
        : []),
    ],
    /^@\/games\//,
  );
  const entry = hasStats
    ? `{ home: ${camel}Home, AccountStats: ${pascal}StatsPanel, rolePortraits: [] }`
    : `{ home: ${camel}Home, rolePortraits: [] }`;
  return replaceOnce(
    file,
    withImport,
    /(const CLIENT_GAMES: \{ readonly \[TGameType in GameType\]: ClientGameModule \} = \{[\s\S]*?)(\n\};)/,
    (_match, head, tail) => `${head}\n  ${gameId}: ${entry},${tail}`,
  );
}

/** Register the generated real-game preview in the shared local preview host. */
export function editPreviewGames(content, { gameId, camel }) {
  const file = 'packages/web/preview/previewGames.ts';
  if (content.includes(`from './${camel}Preview'`))
    fail(file, `'${gameId}' is already registered in the preview host.`);
  const withImport = insertImportsSorted(
    file,
    content,
    [`import { ${camel}Preview } from './${camel}Preview';`],
    /^\.\//,
  );
  return replaceOnce(
    file,
    withImport,
    /(export const previewGames: readonly PreviewGame\[\] = \[)([^\]]*)(\];)/,
    (_match, head, body, tail) => `${head}${body.trim().replace(/,$/, '')}, ${camel}Preview${tail}`,
  );
}

/** Register the generated owned table without relaxing the exhaustive ownership contract. */
export function editStatsTableOwner(content, { gameId, features }) {
  if (features.stats !== 'enabled') return content;
  const file = 'contracts/architecture.contract.test.ts';
  const table = `${gameId}_user_stats`;
  const pattern = /(const expectedOwners = new Map<string, string>\(\[\n)([\s\S]*?)(    \]\);)/;
  return replaceOnce(file, content, pattern, (_match, head, body, tail) => {
    if (body.includes(`'${table}'`)) fail(file, `${table} is already registered.`);
    const lines = body.trimEnd().split('\n');
    lines.push(`      ['${table}', 'packages/api-worker/src/games/${gameId}/dbSchema.ts'],`);
    lines.sort((left, right) => left.localeCompare(right));
    return `${head}${lines.join('\n')}\n${tail}`;
  });
}

/**
 * Register the statically imported client factory and the per-page cached module initialization.
 */
export function editClientModuleLoaders(content, { gameId, pascal }) {
  const file = 'packages/web/src/games/clientModules.tsx';
  if (content.includes(`from '@/games/${gameId}/module'`))
    fail(file, `'${gameId}' already has a client module loader.`);
  const withImport = insertImportsSorted(
    file,
    content,
    [`import { create${pascal}ClientModule } from '@/games/${gameId}/module';`],
    /^@\/games\//,
  );
  const withLoader = replaceOnce(
    file,
    withImport,
    /(const CLIENT_GAME_FACTORIES: ClientGameFactories = \{[\s\S]*?)(\n\};)/,
    (_match, head, tail) => `${head}\n  ${gameId}: create${pascal}ClientModule,${tail}`,
  );
  return replaceOnce(
    file,
    withLoader,
    /(const moduleLoads: ClientGameModuleLoads = \{[\s\S]*?)(\n  \};)/,
    (_match, head, tail) =>
      `${head}\n    ${gameId}: cacheLoad(() => loadModule('${gameId}')),${tail}`,
  );
}

/**
 * Register the client's dispatch site in the bot dispatch discipline
 * contract (#149): DISPATCH_SITES is exhaustive over GameType and the
 * generated room-state hook dispatches only through the platform
 * useReadyRoomSession.submit (seat actions pass `{ controlledSeat }`).
 */
export function editDispatchDiscipline(content, { gameId, pascal }) {
  const file = 'botDispatchDiscipline.contract.test.ts';
  if (content.includes(`games/${gameId}/room/hooks/`))
    fail(file, `'${gameId}' is already registered.`);
  const entry = `  ${gameId}: ['games/${gameId}/room/hooks/use${pascal}RoomState.ts'],\n`;
  // Anchor on the record close plus the header of the block that follows
  // (the direct-dispatch allow-list): the previous entry's closing shape is
  // not stable across generations (the formatting pass collapses a short
  // generated entry onto one line), so keying on it would make the second
  // generation into the same repository fail to find its anchor.
  return replaceOnce(
    file,
    content,
    /(\n)(\};\n\n\/\*\*\n \* 允许绕过平台漏斗直接 `session\.dispatch` 的站点)/,
    (match, newline, head) => `${newline}${entry}${head}`,
  );
}

/**
 * Register the game's guidance matrix in the registry contract, which
 * covers every game: the import joins the @/ alias import group in specifier order and the row is
 * appended to the GUIDANCE_MATRICES literal.
 * The constant name derives exactly like the template's
 * __GAME_UPPER__ token (gameId uppercased), so the registered name
 * always matches the export of the matrix file generated alongside.
 */
export function editGuidanceMatrixRegistry(content, { gameId, camel }) {
  const file = 'packages/web/src/__tests__/roomGuidanceMatrix.contract.test.ts';
  const constant = `${gameId.toUpperCase()}_GUIDANCE_MATRIX`;
  if (content.includes(constant)) fail(file, `'${gameId}' is already registered.`);
  const withImport = insertImportsSorted(
    file,
    content,
    [`import { ${constant} } from '@/games/${gameId}/room/${camel}GuidanceMatrix';`],
    /^@\//,
  );
  return replaceOnce(
    file,
    withImport,
    /(const GUIDANCE_MATRICES: Record<GameType, RoomGuidanceMatrix<string>> = \{[\s\S]*?)(\n\};)/,
    (_match, head, tail) => `${head}\n  ${gameId}: ${constant},${tail}`,
  );
}

/**
 * Register a private-identity game in the identity reveal art coverage contract, which reads every
 * game: the coverage cases check each shown identity draws its own 864×1536 line art file and its
 * dealt card its own 1024px portrait, and the asset-folder cases require every file under
 * `assets/reveal/lineart/` and `assets/reveal/portrait/` to belong to a registered identity, so the
 * game's own folders must be registered with it. Both imports join their alias import group in
 * specifier order; the names derive like the template tokens (`__GAME_UPPER___TODO_IDENTITY`, the
 * game's `assets/revealArt`).
 */
export function editRevealArtCoverage(content, { gameId, pascal, capabilities }) {
  if (!capabilities.identityViewing) return content;
  const file = 'packages/web/src/__tests__/revealArtCoverage.contract.test.ts';
  const identity = `${gameId.toUpperCase()}_TODO_IDENTITY`;
  const getter = `get${pascal}RevealArt`;
  const cardGetter = `get${pascal}CardPortrait`;
  if (content.includes(`'@/games/${gameId}/assets/revealArt'`)) {
    fail(file, `'${gameId}' is already registered.`);
  }
  const withEngineImport = insertImportsSorted(
    file,
    content,
    [`import { ${identity} } from '@game-judge/game-engine/games/${gameId}/public';`],
    /^@game-judge\//,
  );
  const withImports = insertImportsSorted(
    file,
    withEngineImport,
    [
      `import { getRevealArt as ${getter}, getRevealCardPortrait as ${cardGetter} } from '@/games/${gameId}/assets/revealArt';`,
    ],
    /^@\//,
  );
  return replaceOnce(
    file,
    withImports,
    /(\n {2}\];\n\}\n\ndescribe\('identity reveal art coverage')/,
    (_match, tail) =>
      `\n    ...[${identity}].map((id) => ({ key: \`${gameId}/\${id}\`, art: ${getter}(id), portrait: ${cardGetter}(id) })),${tail}`,
  );
}

/**
 * Register the game's review rounds in the review contract, which covers
 * every game: both imports join the @/ alias import group in
 * specifier order, and the row is appended to the REVIEW_CONTRACT literal. Both
 * names derive exactly like the template tokens — `${camel}Review` from
 * review/__GAME_CAMEL__Review, the rounds constant (gameId uppercased,
 * like __GAME_UPPER__) from test-utils/__GAME_ID__State — so the
 * registered names always match the files generated alongside.
 */
export function editReviewContractRegistry(content, { gameId, camel }) {
  const file = 'packages/web/src/__tests__/roomReview.contract.test.ts';
  const contribution = `${camel}Review`;
  const rounds = `${gameId.toUpperCase()}_REVIEW_ROUNDS`;
  if (content.includes(rounds)) fail(file, `'${gameId}' is already registered.`);
  const withImports = insertImportsSorted(
    file,
    content,
    [
      `import { ${contribution} } from '@/games/${gameId}/review/${contribution}';`,
      `import { ${rounds} } from '@/test-utils/${gameId}State';`,
    ],
    /^@\//,
  );
  return replaceOnce(
    file,
    withImports,
    /(const REVIEW_CONTRACT = \{[\s\S]*?)(\n\} as const satisfies Record<Exclude<GameType, 'toolbox'>, ReviewContractCase>;)/,
    (_match, head, tail) => `${head}\n  ${gameId}: reviewCase(${contribution}, ${rounds}),${tail}`,
  );
}

/**
 * Record the generated registration migration in the immutable-migration
 * manifest (file name → sha256, in Wrangler order) that
 * `migration files match the recorded sha256 manifest` checks.
 */
export function editMigrationManifest(content, { migration }) {
  const file = 'contracts/d1MigrationManifest.json';
  let manifest;
  try {
    manifest = JSON.parse(content);
  } catch (error) {
    throw new Error(`${file}: not valid JSON; cannot record ${migration.name}.`, { cause: error });
  }
  const names = Object.keys(manifest);
  if (Object.hasOwn(manifest, migration.name)) fail(file, `${migration.name} is already recorded`);
  if (names.length > 0 && names.at(-1) >= migration.name) {
    fail(file, `${migration.name} does not sort after the last recorded migration`);
  }
  manifest[migration.name] = createHash('sha256').update(migration.content).digest('hex');
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
