import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { deriveCapabilities } from '../lib/new-game/features.mjs';
import { scaffoldArtFiles } from '../lib/new-game/report.mjs';
import { SCAFFOLD_IDENTITY_ID, SCAFFOLD_NIGHT_ROLE_ID } from '../lib/new-game/scaffoldIds.mjs';
import { FEATURE_SCENARIOS, generateNewGame } from '../lib/new-game/testFixtures.mjs';
import { makeRealRepoCopy, typecheckFixture } from './project.mjs';
/**
 * Turn the symlinked path `relativeDir` of a makeRealRepoCopy tree into real directories, one
 * level at a time, whose entries link back to the real repository's. A file written there then
 * lands in the private copy only — never in the shared tree the whole `assets` link points at.
 */
function unshareLinkedDir(root, relativeDir) {
  let current = root;
  for (const segment of relativeDir.split('/')) {
    current = path.join(current, segment);
    if (!fs.lstatSync(current).isSymbolicLink()) continue;
    const target = fs.realpathSync(current);
    fs.unlinkSync(current);
    fs.mkdirSync(current);
    for (const name of fs.readdirSync(target)) {
      fs.symlinkSync(path.join(target, name), path.join(current, name));
    }
  }
  return current;
}

/** A 1×1 lossless WebP: the fixture role portrait. */
const FIXTURE_PORTRAIT_WEBP = Buffer.from(
  'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
  'base64',
);
/** A transparent 864×1536 lossless WebP: the fixture line art, at the size the coverage contract requires. */
const FIXTURE_LINEART_WEBP = Buffer.from(
  'UklGRlgAAABXRUJQVlA4TEsAAAAvX8N/EQcQEREQkCT9/09G9D/jP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z3/+85///Oc///nPf/7zn//83wQA',
  'base64',
);
/** A transparent 1024×1024 lossless WebP: the fixture card portrait, at the size the coverage contract requires. */
const FIXTURE_CARD_PORTRAIT_WEBP = Buffer.from(
  'UklGRkwAAABXRUJQVlA4TEAAAAAv/8P/EAcQEREQCCT7m09QRP8z/vOf//znP//5z3/+85///Oc///nPf/7zn//85z//+c9//vOf//znP//5z/8N',
  'base64',
);
/** The fixture file written for each scaffold art kind. */
const FIXTURE_ART_WEBP = {
  boxArt: FIXTURE_PORTRAIT_WEBP,
  lineart: FIXTURE_LINEART_WEBP,
  cardPortrait: FIXTURE_CARD_PORTRAIT_WEBP,
  portrait: FIXTURE_PORTRAIT_WEBP,
};

/** The cut size a fixture box picture is entered under in the export's sizes.json (px). */
const FIXTURE_BOX_ART_SIZE = [884, 1092];
const GAME_BOX_SIZES_JSON = 'packages/web/src/assets/game-box/sizes.json';

/**
 * Write the scaffold art a generated game must supply itself (the generator borrows no other
 * game's files) as clearly named test fixtures, only inside the private repository copy: box
 * pictures, banners and squares as 1×1 WebPs (only the box enters sizes.json), card
 * portraits as a 1024×1024 WebP, line art as an 864×1536 WebP, role portraits as a 1×1 WebP.
 * `kinds` limits which kinds are written.
 */
function writeScaffoldArtFixtures(
  root,
  gameId,
  capabilities,
  kinds = ['boxArt', 'lineart', 'cardPortrait', 'portrait'],
) {
  for (const { kind, file } of scaffoldArtFiles(gameId, capabilities)) {
    if (!kinds.includes(kind)) continue;
    const target =
      kind === 'portrait'
        ? path.join(unshareLinkedDir(root, path.dirname(file)), path.basename(file))
        : path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, FIXTURE_ART_WEBP[kind]);
  }
  if (kinds.includes('boxArt')) {
    const sizesPath = path.join(root, GAME_BOX_SIZES_JSON);
    const sizes = JSON.parse(fs.readFileSync(sizesPath, 'utf8'));
    fs.writeFileSync(
      sizesPath,
      `${JSON.stringify({ ...sizes, [gameId]: FIXTURE_BOX_ART_SIZE }, null, 2)}\n`,
    );
  }
}

/**
 * Run web vitest over `testPaths` in a generated copy that still lacks some of its own art, and
 * require every file to fail with its expected message: the skeleton never falls back to another
 * game's file.
 */
function expectMissingArtFailures(root, expectations) {
  const run = spawnSync(
    process.execPath,
    [
      resolveVitestBin(root, 'packages/web'),
      'run',
      ...expectations.map(({ testPath }) => testPath),
      '--reporter=json',
    ],
    { cwd: path.join(root, 'packages/web'), encoding: 'utf8' },
  );
  if (run.error !== undefined) throw run.error;
  assert.equal(run.status, 1, `Missing art must fail:\n${run.stdout}\n${run.stderr}`);
  const results = JSON.parse(run.stdout);
  assert.equal(results.numFailedTestSuites, expectations.length, run.stdout);
  for (const { testPath, message } of expectations) {
    const result = results.testResults.find(({ name }) => name.endsWith(testPath));
    assert.ok(result !== undefined, `no result for ${testPath}:\n${run.stdout}`);
    assert.equal(result.status, 'failed', testPath);
    const failure = [
      result.message,
      ...result.assertionResults.flatMap(({ failureMessages }) => failureMessages),
    ].join('\n');
    assert.ok(failure.includes(message), `${testPath} must fail with "${message}":\n${failure}`);
  }
}

/** The vitest CLI a workspace package of `root` resolves. */
function resolveVitestBin(root, packageDir) {
  const vitestPackageJson = createRequire(path.join(root, packageDir, 'package.json')).resolve(
    'vitest/package.json',
  );
  return path.resolve(
    path.dirname(vitestPackageJson),
    JSON.parse(fs.readFileSync(vitestPackageJson, 'utf8')).bin.vitest,
  );
}

// Each independent tree needs a private identity and a narrated catalogue.
// Keep the non-private night role with the isolated identity probe.
const FULL_TOOLCHAIN_SCENARIOS = FEATURE_SCENARIOS.filter(
  (scenario) => scenario.name !== 'in-game word supply',
);
const nightProfiles = new Set([
  'no optional features',
  'private identities',
  'narrated night actions',
  'non-night guided narration',
  'stage deadlines',
]);

export function checkToolchain(context, group) {
  const scenarios = FULL_TOOLCHAIN_SCENARIOS.filter(
    ({ name }) => nightProfiles.has(name) === (group === 'night'),
  );
  // The fixture-repo cases above structurally cannot catch shaping
  // defects: without node_modules both shaping passes skip silently.
  // This case generates in a copy of the real tree (dependencies
  // symlinked in; see makeRealRepoCopy) so prettier and eslint --fix
  // really run. The probe id's PascalCase name sorts ahead of fixed
  // identifier prefixes (Aaprobe before e.g. handle/commit), so
  // simple-import-sort must reorder import/export members — the exact
  // input that used to leave unformatted text behind when the lint
  // pass ran after the format pass with nothing re-formatting after.
  // Fixture cases cover each feature and its required generated files;
  // keep the full generated-project checks to representative profiles.

  const root = makeRealRepoCopy(context);
  const generatedGames = scenarios.map((scenario, index) => {
    const gameId = `aaprobe${index}`;
    const summary = generateNewGame({
      rootDir: root,
      gameId,
      features: scenario.features,
      // A scaffold has no assistant yet. Only the dedicated visibility test opts into production.
      production: false,
      displayName: `探针${index}`,
    });
    assert.equal(summary.formatted, true, `prettier must run for ${scenario.name}`);
    return { gameId, summary, features: scenario.features };
  });
  const require = createRequire(path.join(root, 'package.json'));
  const createdFiles = generatedGames.flatMap(({ summary }) => summary.createdFiles);
  const prettierBin = require.resolve('prettier/bin/prettier.cjs');
  // Same scope the generator's format pass claims: formattable
  // extensions, templates excluded (their rendered outputs are the
  // other entries in the list).
  const formatTargets = createdFiles.filter(
    (file) => /\.(?:ts|tsx|js|mjs|json|md|css)$/.test(file) && !file.endsWith('.tmpl'),
  );
  execFileSync(process.execPath, [prettierBin, '--check', ...formatTargets], {
    cwd: root,
    stdio: 'pipe',
  });
  for (const project of [
    'packages/web/tsconfig.json',
    'packages/game-engine/tsconfig.test.json',
    'packages/api-worker/tsconfig.json',
  ]) {
    typecheckFixture(root, project);
  }
  const eslintBin = path.join(
    path.dirname(require.resolve('eslint/package.json')),
    'bin',
    'eslint.js',
  );
  const lintTargets = createdFiles.filter((file) => /\.(?:ts|tsx)$/.test(file));
  execFileSync(process.execPath, [eslintBin, '--max-warnings', '0', ...lintTargets], {
    cwd: root,
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, '--max-old-space-size=4096']
        .filter(Boolean)
        .join(' '),
    },
  });

  // Generated stylesheets meet the Stylelint rules with no recorded debt: the copy's
  // stylelint-suppressions.json has no entry for a file that did not exist.
  const stylelintBin = path.join(
    path.dirname(require.resolve('stylelint/package.json')),
    'bin',
    'stylelint.mjs',
  );
  const styleTargets = createdFiles.filter((file) => file.endsWith('.css'));
  assert.ok(styleTargets.length > 0, 'the generator emits stylesheets');
  execFileSync(process.execPath, [stylelintBin, '--max-warnings', '0', ...styleTargets], {
    cwd: root,
    stdio: 'pipe',
  });

  // A generated game draws only its own art. Before it exists, its home module fails at load
  // naming its missing box picture; with it, the reveal module fails at load naming the
  // missing line art, then the missing card portrait and each missing role portrait.
  const identityProbe = generatedGames.find(({ features }) => features.identity === 'private');
  const nightProbe = generatedGames.find(({ features }) => features.night === 'narrated');
  assert.ok(identityProbe !== undefined);
  assert.ok(nightProbe !== undefined);
  expectMissingArtFailures(root, [
    {
      testPath: 'src/games/__tests__/homeProductionFilter.contract.test.ts',
      message: `[FAIL-FAST] Missing game box art size ${generatedGames[0].gameId} in assets/game-box/sizes.json`,
    },
  ]);
  for (const { gameId, features } of generatedGames) {
    writeScaffoldArtFixtures(root, gameId, deriveCapabilities(features), ['boxArt']);
  }
  expectMissingArtFailures(root, [
    {
      testPath: `src/games/${identityProbe.gameId}/assets/__tests__/revealArt.test.ts`,
      message: `[FAIL-FAST] Missing reveal line art assets/reveal/lineart/${identityProbe.gameId}/${SCAFFOLD_IDENTITY_ID}`,
    },
  ]);
  for (const { gameId, features } of generatedGames) {
    writeScaffoldArtFixtures(root, gameId, deriveCapabilities(features), ['lineart']);
  }
  expectMissingArtFailures(root, [
    {
      testPath: `src/games/${identityProbe.gameId}/assets/__tests__/revealArt.test.ts`,
      message: `[FAIL-FAST] Missing reveal portrait assets/reveal/portrait/${identityProbe.gameId}/${SCAFFOLD_IDENTITY_ID}.webp`,
    },
  ]);
  for (const { gameId, features } of generatedGames) {
    writeScaffoldArtFixtures(root, gameId, deriveCapabilities(features), [
      'cardPortrait',
      'portrait',
    ]);
  }
  // Both roles can share one game. Leave exactly one import unresolved per run.
  for (const [gameId, roleId] of [
    [identityProbe.gameId, SCAFFOLD_IDENTITY_ID],
    [nightProbe.gameId, SCAFFOLD_NIGHT_ROLE_ID],
  ]) {
    const message = `assets/avatars/web/${gameId}-${roleId}.webp`;
    const target = path.join(root, message);
    fs.unlinkSync(target);
    expectMissingArtFailures(root, [
      {
        testPath: `src/games/${gameId}/room/__tests__/${gameId}GuidanceMatrix.test.ts`,
        message,
      },
    ]);
    fs.writeFileSync(target, FIXTURE_PORTRAIT_WEBP);
  }

  const webTestPaths = [
    ...generatedGames.map(({ gameId }) => `src/games/${gameId}`),
    'src/__tests__',
    'src/games/__tests__/homeProductionFilter.contract.test.ts',
    'src/games/__tests__/accountStatsMedia.test.ts',
    // The generated rules.ts must pass the rules contract (one doc per game type, quick start,
    // no bot copy) like a shipped game's.
    'src/games/__tests__/gameRules.contract.test.ts',
  ];
  execFileSync(process.execPath, [resolveVitestBin(root, 'packages/web'), 'run', ...webTestPaths], {
    cwd: path.join(root, 'packages/web'),
    stdio: 'inherit',
  });
  const engineTestPaths = [
    ...generatedGames.map(({ gameId }) => `src/games/${gameId}`),
    'src/platform/__tests__/phaseDeadlineVariants.contract.test.ts',
    'src/platform/__tests__/gameRegistry.contract.test.ts',
  ];
  const unimplementedCatalogues = generatedGames
    .filter(({ features }) => features.night === 'narrated')
    .map(({ gameId }) => `src/games/${gameId}/__tests__/nightCatalogue.integration.test.ts`);
  assert.ok(unimplementedCatalogues.length > 0);
  const incomplete = spawnSync(
    process.execPath,
    [
      resolveVitestBin(root, 'packages/game-engine'),
      'run',
      ...unimplementedCatalogues,
      '--reporter=json',
    ],
    { cwd: path.join(root, 'packages/game-engine'), encoding: 'utf8' },
  );
  if (incomplete.error !== undefined) throw incomplete.error;
  assert.equal(
    incomplete.status,
    1,
    `Unimplemented catalogues must fail:\n${incomplete.stdout}\n${incomplete.stderr}`,
  );
  const catalogueResults = JSON.parse(incomplete.stdout);
  assert.equal(catalogueResults.numFailedTests, unimplementedCatalogues.length * 2);
  for (const result of catalogueResults.testResults) {
    for (const assertion of result.assertionResults) {
      assert.equal(assertion.status, 'failed');
      assert.ok(assertion.failureMessages.join('\n').includes('[GAMEPLAY INCOMPLETE]'));
    }
  }
  execFileSync(
    process.execPath,
    [
      resolveVitestBin(root, 'packages/game-engine'),
      'run',
      ...engineTestPaths,
      ...unimplementedCatalogues.flatMap((file) => ['--exclude', file]),
    ],
    { cwd: path.join(root, 'packages/game-engine'), stdio: 'inherit' },
  );
  // The generated tree must keep the root D1 contracts green: the registration migration
  // adds only the game_types row, so word_games still equals GAME_WORD_GAMES (a word-library
  // probe is among the scenarios).
  if (group === 'combined') {
    assert.ok(generatedGames.some(({ features }) => features.wordSupply !== 'none'));
  }
  execFileSync(
    process.execPath,
    [
      resolveVitestBin(root, '.'),
      'run',
      'contracts/d1Catalog.contract.test.ts',
      'contracts/d1MigrationRules.contract.test.ts',
      'contracts/revealArtOwnership.contract.test.ts',
    ],
    { cwd: root, stdio: 'inherit' },
  );
  const workerTestPaths = generatedGames.map(({ gameId }) => `src/games/${gameId}`);
  execFileSync(
    process.execPath,
    [resolveVitestBin(root, 'packages/api-worker'), 'run', ...workerTestPaths],
    { cwd: path.join(root, 'packages/api-worker'), stdio: 'inherit' },
  );
}
