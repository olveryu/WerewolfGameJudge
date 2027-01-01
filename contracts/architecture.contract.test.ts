/**
 * architecture.contract — Layer boundary guard
 *
 * Enforces the project's unidirectional dependency rules across the engine, the Worker and the
 * web client (packages/web/src):
 *   UI → shared room or game-owned runtime → platform protocols
 *   UI → Application → Infrastructure (services/infra, services/cloudflare)
 *
 * Forbidden directions:
 *   - services/ → routes/ or games/  (infra must not know about UI)
 *   - game-engine → client code  (domain is leaf)
 *   - routes/ → services/ with runtime (non-type) imports
 */

import fs from 'node:fs';
import path from 'node:path';

import { GAME_ENGINE_CATALOG } from '@game-judge/game-engine/games/catalog';
import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';
import { getAssistantRoutePath } from '@game-judge/game-engine/platform/assistant';
import { GAME_TYPES, type GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import ts from 'typescript';
import { unstable_readConfig as readWranglerConfig } from 'wrangler';

import {
  type GameWorkerWorkflowRegistration,
  WORKER_GAME_REGISTRY,
} from '../packages/api-worker/src/games/registry';
import {
  getModuleSpecifiers,
  getRuntimeModuleSpecifiers,
} from '../packages/game-engine/src/platform/__tests__/moduleSpecifiers';
import { patternProblems, RUNTIME_VALUE, usesPatternOperator } from './support/d1Sql';

const GAME_ENGINE_PACKAGE = '@game-judge/game-engine';

function isSharedGameEngineSpecifier(specifier: string): boolean {
  return [`${GAME_ENGINE_PACKAGE}/platform/`, `${GAME_ENGINE_PACKAGE}/product/`].some((prefix) =>
    specifier.startsWith(prefix),
  );
}

// ─── Shared file walker ─────────────────────────────────────────────────────

function getAllProductionFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['__tests__', '__mocks__', 'node_modules'].includes(entry.name)) continue;
      results.push(...getAllProductionFiles(fullPath));
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.') &&
      !entry.name.includes('.stories.')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

function getTopLevelProductionDirectories(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && getAllProductionFiles(path.join(dir, entry.name)).length > 0,
    )
    .map((entry) => entry.name)
    .sort();
}

function getTopLevelProductionFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
        !entry.name.includes('.test.') &&
        !entry.name.includes('.spec.'),
    )
    .map((entry) => entry.name)
    .sort();
}

function isPathWithin(directory: string, candidate: string): boolean {
  return candidate === directory || candidate.startsWith(`${directory}${path.sep}`);
}

function hasPathSegment(specifier: string, segment: string): boolean {
  return specifier.split('/').includes(segment);
}

function parseStringRecord(value: unknown, source: string): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${source} must contain an object`);
  }

  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') {
      throw new Error(`${source}.${key} must contain a string`);
    }
    result[key] = entry;
  }
  return result;
}

function getSqliteTableNames(filePath: string): readonly string[] {
  const source = fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const tableNames: string[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'sqliteTable'
    ) {
      const tableName = node.arguments[0];
      if (tableName === undefined || !ts.isStringLiteralLike(tableName)) {
        throw new Error(
          `[FAIL-FAST] ${path.relative(process.cwd(), filePath)} declares a non-literal SQLite table`,
        );
      }
      tableNames.push(tableName.text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return tableNames;
}

function hasZodObjectCall(filePath: string): boolean {
  const source = fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let found = false;

  function visit(node: ts.Node): void {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'z' &&
      node.expression.name.text === 'object'
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function hasPropertyAccess(filePath: string, propertyName: string): boolean {
  const source = fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  let found = false;

  function visit(node: ts.Node): void {
    if (ts.isPropertyAccessExpression(node) && node.name.text === propertyName) {
      found = true;
      return;
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function getOrdinaryTypeAssertions(filePath: string, source?: string): readonly string[] {
  const content = source ?? fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const violations: string[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isTypeAssertionExpression(node) ||
      (ts.isAsExpression(node) && node.type.getText(sourceFile) !== 'const')
    ) {
      const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
      violations.push(`${path.relative(process.cwd(), filePath)}:${line}`);
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

function getIdentifierNames(filePath: string): readonly string[] {
  const source = fs.readFileSync(filePath, 'utf-8');
  const sourceFile = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const names = new Set<string>();

  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return [...names];
}

function isGameDomainSpecifier(specifier: string): boolean {
  return GAME_TYPES.some((gameType) => {
    const domainPath = `/games/${gameType}/domain`;
    return specifier.endsWith(domainPath) || specifier.includes(`${domainPath}/`);
  });
}

function isGameTestingSpecifier(specifier: string): boolean {
  return GAME_TYPES.some((gameType) => {
    const testingPath = `/games/${gameType}/testing`;
    return specifier.endsWith(testingPath) || specifier.includes(`${testingPath}/`);
  });
}

// ─── Paths ──────────────────────────────────────────────────────────────────

const srcDir = path.join(process.cwd(), 'packages', 'web', 'src');
const routesDir = path.join(srcDir, 'routes');
const productComponentsDir = path.join(srcDir, 'components');
const sharedRoomDir = path.join(srcDir, 'features', 'room');
const gamesDir = path.join(srcDir, 'games');
const servicesDir = path.join(srcDir, 'services');
const gameEngineDir = path.join(process.cwd(), 'packages', 'game-engine', 'src');
const engineGamesDir = path.join(gameEngineDir, 'games');
const workerDir = path.join(process.cwd(), 'packages', 'api-worker');
const workerSrcDir = path.join(workerDir, 'src');
const workerPlatformDir = path.join(workerSrcDir, 'platform');
const workerGamesDir = path.join(workerSrcDir, 'games');
const pagesFunctionsDir = path.join(process.cwd(), 'functions');

const routesFiles = getAllProductionFiles(routesDir);
const productComponentFiles = getAllProductionFiles(productComponentsDir);
const sharedRoomFiles = getAllProductionFiles(sharedRoomDir);
const servicesFiles = getAllProductionFiles(servicesDir);
const srcFiles = getAllProductionFiles(srcDir);
const gameEngineFiles = getAllProductionFiles(gameEngineDir);
const workerPlatformFiles = getAllProductionFiles(workerPlatformDir);
const workerFiles = getAllProductionFiles(workerSrcDir);
const workerFileSet = new Set(workerFiles);

/** Repo-relative path, the form every expected file list uses. */
function repoPath(filePath: string): string {
  return path.relative(process.cwd(), filePath);
}

/**
 * A source file parsed with its parent links, as TSX when its name says so. `text` stands in for
 * the file's contents (a probe); without it the file is read from disk.
 */
function parseSourceFile(filePath: string, text?: string): ts.SourceFile {
  return ts.createSourceFile(
    filePath,
    text ?? fs.readFileSync(filePath, 'utf-8'),
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
}

const gameWorkflows = GAME_TYPES.flatMap(
  (gameType): readonly GameWorkerWorkflowRegistration[] =>
    WORKER_GAME_REGISTRY[gameType].workerWorkflows,
);
const allWorkflows = [
  ...gameWorkflows,
  {
    workflowName: 'word-submission-review',
    binding: 'WORD_SUBMISSION_REVIEW',
    exportName: 'WordSubmissionReviewWorkflow',
    modulePath: './features/wordSubmissions/reviewWorkflow',
  },
];

function resolveWorkerRelativeModule(importer: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(importer), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  const resolved = candidates.find((candidate) => workerFileSet.has(candidate));
  if (resolved === undefined) {
    throw new Error(
      `[FAIL-FAST] Worker architecture test cannot resolve ${specifier} from ${path.relative(process.cwd(), importer)}`,
    );
  }
  return resolved;
}

// ─── Rule 1: services/ must NOT import UI ownership roots ───────────────────

describe('Layer boundary: services → UI (forbidden)', () => {
  it('should find services files to check', () => {
    expect(servicesFiles.length).toBeGreaterThan(0);
  });

  it.each(servicesFiles)('%s must not import routes/ or games/', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter(
      (specifier) => hasPathSegment(specifier, 'routes') || specifier.startsWith('@/games/'),
    );
    expect(violations).toEqual([]);
  });
});

// ─── Rule 2: game-engine must NOT import client code ─────────────────────────

describe('Layer boundary: game-engine → client (forbidden)', () => {
  it('should find game-engine files to check', () => {
    expect(gameEngineFiles.length).toBeGreaterThan(0);
  });

  it.each(gameEngineFiles)('%s must not import client code', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter((specifier) => {
      if (specifier.startsWith('@/')) return true;
      if (!specifier.startsWith('.')) return false;
      return isPathWithin(srcDir, path.resolve(path.dirname(filePath), specifier));
    });
    expect(violations).toEqual([]);
  });
});

describe('Game-engine package boundary: consumers use explicit public APIs', () => {
  const consumerFiles = [...srcFiles, ...workerFiles];
  const removedOwnershipPrefixes = [
    '@game-judge/game-engine/growth',
    '@game-judge/game-engine/utils',
  ] as const;

  it.each(consumerFiles)('%s must use explicit game-engine public APIs', (filePath) => {
    const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));

    const expectNoImports = (violations: string[], diagnostic: string) => {
      expect.soft(violations, `${filePath} ${diagnostic}`).toEqual([]);
    };

    expectNoImports(
      imports.filter((specifier) => specifier === GAME_ENGINE_PACKAGE),
      'must not import the aggregate package root',
    );
    expectNoImports(
      imports.filter(isGameDomainSpecifier),
      'must not import a game-owned domain deep path',
    );
    expectNoImports(
      imports.filter(isGameTestingSpecifier),
      'must not import a game testing API in production',
    );
    expectNoImports(
      imports.filter((specifier) =>
        removedOwnershipPrefixes.some(
          (prefix) => specifier === prefix || specifier.startsWith(`${prefix}/`),
        ),
      ),
      'must not import a removed engine ownership path',
    );
  });
});

function webImportPath(filePath: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return path.resolve(srcDir, specifier.slice(2));
  return specifier.startsWith('.') ? path.resolve(path.dirname(filePath), specifier) : null;
}

describe('Platform ownership', () => {
  it.each(getAllProductionFiles(path.join(srcDir, 'platform')))(
    '%s must not depend on Web features or services, including their types',
    (filePath) => {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      expect(
        imports.filter((specifier) => {
          const target = webImportPath(filePath, specifier);
          if (!target) return false;
          return (
            isPathWithin(path.join(srcDir, 'features'), target) || isPathWithin(servicesDir, target)
          );
        }),
      ).toEqual([]);
    },
  );

  it.each(workerPlatformFiles)(
    '%s may reference features only for account foreign keys',
    (filePath) => {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      const schema = ['room', 'userInbox'].some(
        (owner) => filePath === path.join(workerPlatformDir, owner, 'dbSchema.ts'),
      );
      expect(
        imports.filter((specifier) => {
          const target = resolveWorkerRelativeModule(filePath, specifier);
          if (!target || !isPathWithin(path.join(workerSrcDir, 'features'), target)) return false;
          return !schema || target !== path.join(workerSrcDir, 'features/account/dbSchema.ts');
        }),
      ).toEqual([]);
    },
  );
});

describe('Layer boundary: Worker platform → game composition (forbidden)', () => {
  it('should find Worker platform files to check', () => {
    expect(workerPlatformFiles.length).toBeGreaterThan(0);
  });

  it.each(workerPlatformFiles)(
    '%s must receive game modules through platform ports',
    (filePath) => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const violations = getModuleSpecifiers(filePath, content).filter((specifier) =>
        hasPathSegment(specifier, 'games'),
      );
      expect(violations).toEqual([]);
    },
  );

  it.each(workerPlatformFiles)('%s must not reach a game implementation transitively', (entry) => {
    const visited = new Set<string>();
    const pending = [entry];
    const violations: string[] = [];

    while (pending.length > 0) {
      const filePath = pending.pop();
      if (filePath === undefined || visited.has(filePath)) continue;
      visited.add(filePath);

      const specifiers = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      for (const specifier of specifiers) {
        const dependency = resolveWorkerRelativeModule(filePath, specifier);
        if (dependency === null) continue;
        if (isPathWithin(workerGamesDir, dependency)) {
          violations.push(path.relative(process.cwd(), dependency));
          continue;
        }
        pending.push(dependency);
      }
    }

    expect(violations).toEqual([]);
  });
});

describe('Worker ownership: game-specific persistence and HTTP stay game-owned', () => {
  const removedWorkerPaths = [
    'packages/api-worker/src/__tests__/fibGameRoom.test.ts',
    'packages/api-worker/src/__tests__/fibWordProvider.test.ts',
    'packages/api-worker/src/__tests__/settleGameResults.test.ts',
    'packages/api-worker/src/__tests__/werewolfPublicStats.test.ts',
    'packages/api-worker/src/db/schema.ts',
    'packages/api-worker/src/growth/settleGameResults.ts',
    'packages/api-worker/src/handlers/geminiProxy.ts',
    'packages/api-worker/src/schemas/gemini.ts',
    'packages/api-worker/src/features/auth/WeChatAuthProxy.ts',
    'packages/api-worker/src/features/auth/weChatAuthStub.ts',
    'packages/api-worker/src/features/auth/userProfile.ts',
  ];

  it.each(removedWorkerPaths)('%s must not exist', (relativePath) => {
    expect(fs.existsSync(path.join(process.cwd(), relativePath))).toBe(false);
  });

  it('keeps the runtime Drizzle driver schema-free', () => {
    const dbIndex = fs.readFileSync(path.join(workerSrcDir, 'db', 'index.ts'), 'utf-8');
    const imports = getModuleSpecifiers(path.join(workerSrcDir, 'db', 'index.ts'), dbIndex);

    expect(imports.filter((specifier) => hasPathSegment(specifier, 'games'))).toEqual([]);
    expect(dbIndex).toContain('return drizzle(d1);');
  });

  it('declares every physical D1 table exactly once in its owner module', () => {
    const expectedOwners = new Map<string, string>([
      ['admin_reward_grants', 'packages/api-worker/src/features/admin/dbSchema.ts'],
      ['avalon_user_stats', 'packages/api-worker/src/games/avalon/dbSchema.ts'],
      ['decrypto_round_word_selections', 'packages/api-worker/src/games/decrypto/dbSchema.ts'],
      ['decrypto_user_stats', 'packages/api-worker/src/games/decrypto/dbSchema.ts'],
      ['decrypto_word_packs', 'packages/api-worker/src/games/decrypto/dbSchema.ts'],
      ['decrypto_words', 'packages/api-worker/src/games/decrypto/dbSchema.ts'],
      ['drawbluff_user_stats', 'packages/api-worker/src/games/drawbluff/dbSchema.ts'],
      ['drawguess_user_stats', 'packages/api-worker/src/games/drawguess/dbSchema.ts'],
      ['editorial_model_requests', 'packages/api-worker/src/platform/ai/dbSchema.ts'],
      ['feedback_deliveries', 'packages/api-worker/src/features/feedback/dbSchema.ts'],
      ['feedback_replies', 'packages/api-worker/src/features/feedback/dbSchema.ts'],
      ['feedbacks', 'packages/api-worker/src/features/feedback/dbSchema.ts'],
      ['fib_round_word_selections', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fib_word_generation_cycles', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fib_word_sequence', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fib_word_supply_state', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fib_word_usages', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fib_words', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['fibking_user_stats', 'packages/api-worker/src/games/fibking/dbSchema.ts'],
      ['forehead_user_stats', 'packages/api-worker/src/games/forehead/dbSchema.ts'],
      ['game_settlement_results', 'packages/api-worker/src/games/werewolf/dbSchema.ts'],
      ['login_attempts', 'packages/api-worker/src/features/auth/dbSchema.ts'],
      ['password_reset_tokens', 'packages/api-worker/src/features/auth/dbSchema.ts'],
      ['pictionary_user_stats', 'packages/api-worker/src/games/pictionary/dbSchema.ts'],
      ['refresh_token_rotations', 'packages/api-worker/src/features/auth/dbSchema.ts'],
      ['refresh_tokens', 'packages/api-worker/src/features/auth/dbSchema.ts'],
      ['room_game_starts', 'packages/api-worker/src/platform/room/dbSchema.ts'],
      ['room_participants', 'packages/api-worker/src/platform/room/dbSchema.ts'],
      ['rooms', 'packages/api-worker/src/platform/room/dbSchema.ts'],
      ['secrethitler_user_stats', 'packages/api-worker/src/games/secrethitler/dbSchema.ts'],
      ['spotmatch_user_stats', 'packages/api-worker/src/games/spotmatch/dbSchema.ts'],
      ['storyrelay_user_stats', 'packages/api-worker/src/games/storyrelay/dbSchema.ts'],
      ['toolbox_identity_presets', 'packages/api-worker/src/games/toolbox/dbSchema.ts'],
      ['undercover_round_word_selections', 'packages/api-worker/src/games/undercover/dbSchema.ts'],
      ['undercover_user_stats', 'packages/api-worker/src/games/undercover/dbSchema.ts'],
      ['undercover_word_packs', 'packages/api-worker/src/games/undercover/dbSchema.ts'],
      ['undercover_word_pairs', 'packages/api-worker/src/games/undercover/dbSchema.ts'],
      ['user_event_inbox', 'packages/api-worker/src/platform/userInbox/dbSchema.ts'],
      ['user_stats', 'packages/api-worker/src/features/account/dbSchema.ts'],
      ['users', 'packages/api-worker/src/features/account/dbSchema.ts'],
      ['werewolf_legacy_camp_counts', 'packages/api-worker/src/games/werewolf/dbSchema.ts'],
      ['wx_claims', 'packages/api-worker/src/features/auth/dbSchema.ts'],
    ]);
    const actualOwners = workerFiles
      .flatMap((filePath) =>
        getSqliteTableNames(filePath).map(
          (tableName) =>
            [tableName, path.relative(process.cwd(), filePath)] satisfies [string, string],
        ),
      )
      .sort(([left], [right]) => left.localeCompare(right));

    expect(actualOwners).toEqual([...expectedOwners.entries()]);
  });

  it('keeps game-owned DB schemas independent from the runtime driver and removed aggregate', () => {
    const gameSchemaFiles = GAME_TYPES.map((gameType) =>
      path.join(workerGamesDir, gameType, 'dbSchema.ts'),
    ).filter((filePath) => fs.existsSync(filePath));

    expect(gameSchemaFiles.length).toBeGreaterThan(0);
    for (const filePath of gameSchemaFiles) {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      expect(imports.filter((specifier) => /\/db(?:\/index|\/schema)?$/.test(specifier))).toEqual(
        [],
      );
    }
  });

  it('defines each game-owned physical table only in its owner schema', () => {
    const fibSchema = fs.readFileSync(path.join(workerGamesDir, 'fibking', 'dbSchema.ts'), 'utf-8');
    const werewolfSchema = fs.readFileSync(
      path.join(workerGamesDir, 'werewolf', 'dbSchema.ts'),
      'utf-8',
    );

    expect(fibSchema).toMatch(/'fib_words'[\s\S]*'fib_word_usages'/);
    expect(fibSchema).not.toMatch(/werewolf_legacy_camp_counts|game_settlement_results/);
    expect(werewolfSchema).toMatch(/'werewolf_legacy_camp_counts'[\s\S]*'game_settlement_results'/);
    expect(werewolfSchema).not.toMatch(/fib_words|fib_word_usages/);
  });

  it('composes multiple concrete Worker games only in the catalog and Workflow entrypoint', () => {
    const multiGameConsumers = workerFiles.filter((filePath) => {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      const importedGames = GAME_TYPES.filter((gameType) =>
        imports.some((specifier) => specifier.split('/').includes(gameType)),
      );
      return importedGames.length > 1;
    });

    expect(multiGameConsumers.map((filePath) => path.relative(process.cwd(), filePath))).toEqual([
      'packages/api-worker/src/games/catalog.ts',
      'packages/api-worker/src/index.ts',
    ]);
  });

  it('registers game HTTP routes through the Worker catalog only', () => {
    const workerEntryPath = path.join(workerSrcDir, 'index.ts');
    const workerEntry = fs.readFileSync(workerEntryPath, 'utf-8');
    const entryImports = getModuleSpecifiers(workerEntryPath, workerEntry);
    const concreteGameImports = entryImports.filter((specifier) =>
      GAME_TYPES.some((gameType) => specifier.split('/').includes(gameType)),
    );
    const providerNamedRouteOwners = workerFiles.filter((filePath) =>
      fs.readFileSync(filePath, 'utf-8').includes('/gemini-proxy'),
    );

    expect(entryImports).toContain('./games/catalog');
    // Export order belongs to simple-import-sort; the contract is the exact set of workflows.
    expect([...concreteGameImports].sort()).toEqual(
      gameWorkflows.map((workflow) => workflow.modulePath).sort(),
    );
    const exports = parseSourceFile(workerEntryPath, workerEntry).statements.filter(
      ts.isExportDeclaration,
    );
    for (const { modulePath, exportName } of allWorkflows) {
      const exported = exports.some(
        (node) =>
          !node.isTypeOnly &&
          node.moduleSpecifier !== undefined &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === modulePath &&
          node.exportClause !== undefined &&
          ts.isNamedExports(node.exportClause) &&
          node.exportClause.elements.some(
            (element) =>
              !element.isTypeOnly &&
              element.name.text === exportName &&
              (element.propertyName ?? element.name).text === exportName,
          ),
      );
      expect(exported, `${modulePath}: ${exportName}`).toBe(true);
    }
    expect(providerNamedRouteOwners).toEqual([]);
  });

  it('keeps Worker registrations exhaustive and unique, matching shared capabilities', () => {
    expect(Object.keys(WORKER_GAME_REGISTRY)).toEqual([...GAME_TYPES]);
    for (const key of ['workflowName', 'binding', 'exportName'] as const) {
      expect(new Set(allWorkflows.map((workflow) => workflow[key])).size, key).toBe(
        allWorkflows.length,
      );
    }
    const routes = GAME_TYPES.flatMap(
      (game): readonly string[] => WORKER_GAME_REGISTRY[game].httpRoutes,
    );
    expect(new Set(routes).size).toBe(routes.length);
    for (const game of GAME_TYPES) {
      const { httpRoutes, workerWorkflows } = WORKER_GAME_REGISTRY[game];
      expect(
        httpRoutes.some((route) => route === getAssistantRoutePath(game)),
        game,
      ).toBe(GAME_REGISTRY[game].hasAssistant);
      expect(
        workerWorkflows.some((workflow) => workflow.exportName.endsWith('WordSupplyWorkflow')),
        game,
      ).toBe(GAME_ENGINE_CATALOG[game].capabilities.wordLibrary);
    }
  });

  it('welds registry and platform workflows to Wrangler and generated Worker bindings', () => {
    const config: unknown = readWranglerConfig({ config: path.join(workerDir, 'wrangler.toml') });
    expect(config).toHaveProperty('workflows.length', allWorkflows.length);
    for (const { workflowName, binding, exportName } of allWorkflows) {
      expect(config).toHaveProperty(
        'workflows',
        expect.arrayContaining([
          expect.objectContaining({ name: workflowName, binding, class_name: exportName }),
        ]),
      );
    }

    // Payloads can be structurally identical. Check the referenced class as well as the Worker types.
    const generated = parseSourceFile(path.join(workerDir, 'worker-configuration.d.ts'));
    const bindings = generated.statements
      .filter(ts.isInterfaceDeclaration)
      .filter(
        (node) =>
          node.name.text === '__BaseEnv_WorkerBindings' || node.name.text === 'WorkerBindings',
      )
      .flatMap((node) => node.members.filter(ts.isPropertySignature));
    for (const { binding, exportName } of allWorkflows) {
      const member = bindings.find(
        (node) => ts.isIdentifier(node.name) && node.name.text === binding,
      );
      const imports: string[] = [];
      function collect(node: ts.Node): void {
        if (
          ts.isImportTypeNode(node) &&
          ts.isLiteralTypeNode(node.argument) &&
          ts.isStringLiteral(node.argument.literal) &&
          node.qualifier
        ) {
          imports.push(`${node.argument.literal.text}:${node.qualifier.getText(generated)}`);
        }
        ts.forEachChild(node, collect);
      }
      if (member?.type) collect(member.type);
      expect(imports, binding).toEqual([`./src/index:${exportName}`]);
    }
  });
});

describe('Game registry: declared cross-package facts resolve', () => {
  it('keeps only the benchmark behind dynamic imports', () => {
    const dynamicImports: string[] = [];
    for (const file of srcFiles) {
      const source = ts.createSourceFile(
        file,
        fs.readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      );
      function visit(node: ts.Node): void {
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const argument = node.arguments[0];
          const target =
            argument && ts.isStringLiteralLike(argument) ? argument.text : '<nonliteral>';
          dynamicImports.push(`${path.relative(srcDir, file)}:${target}`);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
    expect(dynamicImports.sort()).toEqual(['routes/bench/SceneBenchPage.tsx:./SceneBench']);
  });

  it('statically imports runtime code from each client game owner', () => {
    const entry = path.join(gamesDir, 'clientModules.tsx');
    const imports = getRuntimeModuleSpecifiers(entry, fs.readFileSync(entry, 'utf8')).map(
      (specifier) => webImportPath(entry, specifier),
    );
    for (const gameType of GAME_TYPES) {
      const owner = path.join(gamesDir, gameType);
      expect(
        imports.some((target) => target !== null && isPathWithin(owner, target)),
        gameType,
      ).toBe(true);
    }
  });
});

// ─── Game capabilities: client wiring matches the engine declaration ──────

describe('Game capabilities: client wiring matches the engine declaration', () => {
  it('welds revealAnimation to the own-card reveal content in every game client', () => {
    for (const gameType of GAME_TYPES) {
      const declared = GAME_ENGINE_CATALOG[gameType].capabilities.revealAnimation;
      // The marker is the consumption side: the own-card reveal's content (its line art
      // included), which every game with the reveal builds for the one identity card. A role
      // introduction renders the same card from `IdentityIntroContent`, which cannot carry line
      // art, so a game that only introduces roles (the toolbox) does not count. The declaration
      // key itself never appears in client source, so this cannot self-prove.
      const wired = getAllProductionFiles(path.join(gamesDir, gameType)).some((file) =>
        parseSourceFile(file).statements.some((node) => {
          if (!ts.isImportDeclaration(node)) return false;
          const bindings = node.importClause?.namedBindings;
          return (
            bindings &&
            ts.isNamedImports(bindings) &&
            bindings.elements.some(
              (element) => (element.propertyName ?? element.name).text === 'IdentityRevealContent',
            )
          );
        }),
      );
      expect(declared, gameType).toBe(wired);
    }
  });
});

describe('Worker ownership: source tree is exact', () => {
  it('allows only declared top-level production ownership roots', () => {
    expect(getTopLevelProductionDirectories(workerSrcDir)).toEqual([
      'app',
      'db',
      'e2e',
      'features',
      'games',
      'platform',
    ]);
    expect(getTopLevelProductionFiles(workerSrcDir)).toEqual(['env.ts', 'index.ts']);
  });

  it('derives Worker bindings from the committed Wrangler declaration', () => {
    const envPath = path.join(workerSrcDir, 'env.ts');
    const envSource = fs.readFileSync(envPath, 'utf-8');
    const envSourceFile = ts.createSourceFile(
      envPath,
      envSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const envAliases = envSourceFile.statements.filter(
      (statement): statement is ts.TypeAliasDeclaration =>
        ts.isTypeAliasDeclaration(statement) && statement.name.text === 'Env',
    );
    const handwrittenEnvInterfaces = envSourceFile.statements.filter(
      (statement) => ts.isInterfaceDeclaration(statement) && statement.name.text === 'Env',
    );

    expect(envAliases).toHaveLength(1);
    expect(envAliases[0]?.type.getText(envSourceFile)).toBe('WorkerBindings');
    expect(handwrittenEnvInterfaces).toEqual([]);
    expect(fs.existsSync(path.join(workerDir, 'worker-configuration.d.ts'))).toBe(true);

    const packageJson: unknown = JSON.parse(
      fs.readFileSync(path.join(workerDir, 'package.json'), 'utf-8'),
    );
    if (typeof packageJson !== 'object' || packageJson === null || Array.isArray(packageJson)) {
      throw new Error('api-worker package.json must contain an object');
    }
    if (
      !('scripts' in packageJson) ||
      typeof packageJson.scripts !== 'object' ||
      packageJson.scripts === null ||
      Array.isArray(packageJson.scripts)
    ) {
      throw new Error('api-worker package.json must define scripts');
    }
    if (
      !('devDependencies' in packageJson) ||
      typeof packageJson.devDependencies !== 'object' ||
      packageJson.devDependencies === null ||
      Array.isArray(packageJson.devDependencies)
    ) {
      throw new Error('api-worker package.json must define devDependencies');
    }
    const workerScripts = parseStringRecord(packageJson.scripts, 'api-worker package.json scripts');
    const workerDevDependencies = parseStringRecord(
      packageJson.devDependencies,
      'api-worker package.json devDependencies',
    );
    expect(workerScripts.dev).not.toContain('FIB_WORD_PROVIDER');
    expect(workerScripts.types).toContain('--env-interface WorkerBindings');
    expect(workerScripts['types:check']).toContain('--check');
    expect(workerScripts.typecheck).toContain('types:check');
    expect(workerDevDependencies).not.toHaveProperty('@cloudflare/workers-types');
  });

  it('binds the local seed subprocess to the Worker Wrangler config', () => {
    const seedPath = path.join(process.cwd(), 'scripts', 'seed-local.mjs');
    const seedSource = fs.readFileSync(seedPath, 'utf-8');
    const seedSourceFile = ts.createSourceFile(
      seedPath,
      seedSource,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    const wranglerCalls: ts.CallExpression[] = [];

    function visit(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'execFileSync'
      ) {
        wranglerCalls.push(node);
      }
      ts.forEachChild(node, visit);
    }

    visit(seedSourceFile);
    expect(wranglerCalls).toHaveLength(1);

    const commandArguments = wranglerCalls[0]?.arguments[1];
    if (!commandArguments || !ts.isArrayLiteralExpression(commandArguments)) {
      throw new Error('seed-local.mjs must pass a literal argument array to execFileSync');
    }
    const literalArguments = commandArguments.elements
      .filter(ts.isStringLiteralLike)
      .map((argument) => argument.text);
    expect(literalArguments).toEqual([
      'exec',
      'wrangler',
      'd1',
      'execute',
      'werewolf-db',
      '--local',
      '--config=wrangler.toml',
    ]);
  });

  it('derives Pages runtime types from the committed Wrangler declaration', () => {
    const rootPackageJson: unknown = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8'),
    );
    if (
      typeof rootPackageJson !== 'object' ||
      rootPackageJson === null ||
      Array.isArray(rootPackageJson)
    ) {
      throw new Error('root package.json must contain an object');
    }
    if (
      !('scripts' in rootPackageJson) ||
      typeof rootPackageJson.scripts !== 'object' ||
      rootPackageJson.scripts === null ||
      Array.isArray(rootPackageJson.scripts)
    ) {
      throw new Error('root package.json must define scripts');
    }
    if (
      !('devDependencies' in rootPackageJson) ||
      typeof rootPackageJson.devDependencies !== 'object' ||
      rootPackageJson.devDependencies === null ||
      Array.isArray(rootPackageJson.devDependencies)
    ) {
      throw new Error('root package.json must define devDependencies');
    }

    const pagesTsconfig: unknown = JSON.parse(
      fs.readFileSync(path.join(pagesFunctionsDir, 'tsconfig.json'), 'utf-8'),
    );
    if (
      typeof pagesTsconfig !== 'object' ||
      pagesTsconfig === null ||
      Array.isArray(pagesTsconfig) ||
      !('compilerOptions' in pagesTsconfig) ||
      typeof pagesTsconfig.compilerOptions !== 'object' ||
      pagesTsconfig.compilerOptions === null ||
      Array.isArray(pagesTsconfig.compilerOptions) ||
      !('include' in pagesTsconfig) ||
      !Array.isArray(pagesTsconfig.include)
    ) {
      throw new Error('functions/tsconfig.json must define compilerOptions');
    }

    const pagesConfigPath = path.join(process.cwd(), 'wrangler.jsonc');
    const pagesConfigResult = ts.parseConfigFileTextToJson(
      pagesConfigPath,
      fs.readFileSync(pagesConfigPath, 'utf-8'),
    );
    if (pagesConfigResult.error) {
      throw new Error(ts.flattenDiagnosticMessageText(pagesConfigResult.error.messageText, '\n'));
    }
    const pagesConfig: unknown = pagesConfigResult.config;
    expect(pagesConfig).toMatchObject({
      name: 'werewolfgamejudge',
      pages_build_output_dir: './dist',
      compatibility_date: '2026-04-03',
    });
    expect(pagesConfig).not.toHaveProperty('vars');
    expect(fs.existsSync(path.join(pagesFunctionsDir, 'types.d.ts'))).toBe(true);
    expect(pagesTsconfig.compilerOptions).toMatchObject({ lib: ['ES2022'] });
    expect(pagesTsconfig.compilerOptions).not.toHaveProperty('types');
    expect(pagesTsconfig.include).toContain('types.d.ts');
    const rootScripts = parseStringRecord(rootPackageJson.scripts, 'root package.json scripts');
    const rootDevDependencies = parseStringRecord(
      rootPackageJson.devDependencies,
      'root package.json devDependencies',
    );
    expect(rootScripts['types:pages']).toContain('--env-file env/pages-types.env');
    expect(rootScripts['types:pages:check']).toContain('--check');
    expect(rootScripts.typecheck).toContain('tsc -p functions/tsconfig.json --noEmit');
    expect(rootDevDependencies).toHaveProperty('wrangler');
    expect(rootDevDependencies).not.toHaveProperty('@cloudflare/workers-types');
  });

  it('defines the exact non-game feature ownership roots', () => {
    expect(getTopLevelProductionDirectories(path.join(workerSrcDir, 'features'))).toEqual([
      'account',
      'admin',
      'assistant',
      'auth',
      'feedback',
      'gacha',
      'sharing',
      'wordSubmissions',
    ]);
  });

  it('keeps account, auth, feedback, and game composition files owner-local', () => {
    expect(getTopLevelProductionFiles(path.join(workerSrcDir, 'features', 'account'))).toEqual([
      'authRoutes.ts',
      'avatarRoutes.ts',
      'dbSchema.ts',
      'gameStats.ts',
      'maintenance.ts',
      'matchHistory.ts',
      'matchPolicy.ts',
      'matchSettlement.ts',
      'profile.ts',
      'routes.ts',
      'schemas.ts',
      'settleGameRewards.ts',
      'settlementLedger.ts',
    ]);
    expect(getTopLevelProductionFiles(path.join(workerSrcDir, 'features', 'auth'))).toEqual([
      'dbSchema.ts',
      'maintenance.ts',
      'passwordAttemptBudget.ts',
      'passwordHash.ts',
      'passwordResetEmail.ts',
      'routes.ts',
      'schemas.ts',
      'tokenAuth.ts',
    ]);
    expect(getTopLevelProductionDirectories(path.join(workerSrcDir, 'features', 'auth'))).toEqual([
      'wechat',
    ]);
    expect(
      getTopLevelProductionFiles(path.join(workerSrcDir, 'features', 'auth', 'wechat')),
    ).toEqual(['WeChatAuthProxy.ts', 'weChatAuthStub.ts']);
    expect(getTopLevelProductionFiles(path.join(workerSrcDir, 'features', 'feedback'))).toEqual([
      'dbSchema.ts',
      'delivery.ts',
      'githubWebhookSchemas.ts',
      'history.ts',
      'routes.ts',
      'schemas.ts',
    ]);
    expect(getTopLevelProductionFiles(workerGamesDir)).toEqual([
      'catalog.ts',
      'publicStatsRoutes.ts',
      'registry.ts',
    ]);
  });

  it('defines the exact shared platform ownership roots', () => {
    expect(getTopLevelProductionDirectories(workerPlatformDir)).toEqual([
      'ai',
      'commands',
      'crypto',
      'gameModules',
      'http',
      'observability',
      'realtime',
      'room',
      'storage',
      'telemetry',
      'time',
      'userInbox',
      'wordSupply',
    ]);
    expect(getTopLevelProductionFiles(path.join(workerPlatformDir, 'time'))).toEqual([
      'canonicalIsoTimestamp.ts',
    ]);
  });

  it('keeps application composition and the schema-free DB driver exact', () => {
    expect(getTopLevelProductionFiles(path.join(workerSrcDir, 'app'))).toEqual([
      'GameRoom.ts',
      'scheduled.ts',
    ]);
    expect(getTopLevelProductionFiles(path.join(workerSrcDir, 'db'))).toEqual(['index.ts']);
  });

  it('keeps generic Worker game-module infrastructure platform-owned', () => {
    expect(getTopLevelProductionFiles(path.join(workerPlatformDir, 'gameModules'))).toEqual([
      'effectCommandId.ts',
      'effectDispatch.ts',
      'relayWords.ts',
      'runtimeGameModule.ts',
      'settleDue.ts',
      'workerModule.ts',
    ]);
  });

  it.each(['__tests__', 'durableObjects', 'handlers', 'lib', 'schemas'])(
    'keeps removed horizontal root %s empty',
    (removedRoot) => {
      expect(getAllProductionFiles(path.join(workerSrcDir, removedRoot))).toEqual([]);
    },
  );
});

// ─── Worker runtime SQL: LIKE/GLOB patterns ──────────────────────────────────

/** Drizzle operators that always bind their pattern as a parameter. */
const DRIZZLE_PATTERN_OPERATORS = new Set(['like', 'ilike', 'notLike', 'notIlike']);

/** Whether `node` is a `+` expression, the operator that concatenates SQL fragments in source. */
function isConcatenation(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
}

/** The operands of a `+` chain, left to right. */
function concatenationOperands(node: ts.Expression): ts.Expression[] {
  return isConcatenation(node)
    ? [...concatenationOperands(node.left), ...concatenationOperands(node.right)]
    : [node];
}

/**
 * The SQL text `node` contributes: a literal's own text, with `RUNTIME_VALUE` for each `${…}`
 * substitution and for any operand that is not a literal. Padding keeps the stand-in one word.
 */
function sqlSourceText(node: ts.Expression): string {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    const substitution = isSqlTaggedTemplate(node) ? '?' : RUNTIME_VALUE;
    return (
      node.head.text +
      node.templateSpans.map((span) => ` ${substitution} ${span.literal.text}`).join('')
    );
  }
  return ` ${RUNTIME_VALUE} `;
}

/** Drizzle's `sql` tag (`sql` or `x.sql`): it binds each `${…}` as a `?` parameter. */
function isSqlTaggedTemplate(node: ts.TemplateExpression): boolean {
  const { parent } = node;
  if (!ts.isTaggedTemplateExpression(parent)) return false;
  const tag = ts.isPropertyAccessExpression(parent.tag) ? parent.tag.name : parent.tag;
  return ts.isIdentifier(tag) && tag.text === 'sql';
}

function isSqlLiteral(
  node: ts.Node,
): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node)
  );
}

/** Drizzle pattern operators named by an import or re-export, and `* as` forms that hide them. */
function drizzlePatternOperatorProblems(
  node: ts.ImportDeclaration | ts.ExportDeclaration,
  moduleName: string,
): string[] {
  const bindings = ts.isImportDeclaration(node)
    ? node.importClause?.namedBindings
    : node.exportClause;
  const keyword = ts.isImportDeclaration(node) ? 'import' : 'export';
  if (bindings === undefined) {
    return ts.isExportDeclaration(node)
      ? [`export * from ${moduleName} passes its pattern operators on; export by name`]
      : [];
  }
  if (ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) {
    return [
      `${keyword} * as ${bindings.name.text} from ${moduleName} hides its pattern operators; ${keyword} by name`,
    ];
  }
  return bindings.elements
    .map((element) => (element.propertyName ?? element.name).text)
    .filter((name) => DRIZZLE_PATTERN_OPERATORS.has(name))
    .map((name) => `${name} from drizzle-orm binds its pattern at run time`);
}

/**
 * D1 caps a LIKE or GLOB pattern at 50 bytes, so a pattern bound or built at run time fails with
 * "pattern too complex" once user input is long enough (about 16 CJK characters inside `%…%`).
 * Each piece of SQL in `sourceText` — a string or template literal, or a whole `+` chain holding
 * one — is read as the run-time SQL it builds, with `RUNTIME_VALUE` for every value only known at
 * run time, inside or outside a quoted string. A piece that uses LIKE or GLOB as SQL
 * (`usesPatternOperator`: any upper-case keyword, or a keyword in any case followed by a bind
 * parameter, string, `(` or call) is judged by the migration rules' lexer and pattern rule: the
 * pattern must be one string literal within 50 bytes. Every literal is read wherever it sits, so a
 * cast, a ternary branch or a `const` handed to `.prepare` later is read the same way.
 * Drizzle's pattern operators — imported, re-exported or destructured from a relational-query
 * callback — and `* as` forms of drizzle-orm that would hide them are rejected outright.
 * Substring search over user input goes through `containsIgnoringAsciiCase`
 * (`src/platform/storage/substringSearch.ts`).
 */
function runtimeSqlPatternProblems(fileName: string, sourceText: string): string[] {
  const source = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);
  const problems: string[] = [];
  const judge = (sql: string) => {
    if (usesPatternOperator(sql)) problems.push(...patternProblems(sql));
  };
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith('drizzle-orm')
    ) {
      problems.push(...drizzlePatternOperatorProblems(node, node.moduleSpecifier.text));
    }
    // Drizzle hands its operators to relational-query callbacks: `where: (t, { like }) => …`.
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const key = node.propertyName ?? node.name;
      if (ts.isIdentifier(key) && DRIZZLE_PATTERN_OPERATORS.has(key.text)) {
        problems.push(`destructured ${key.text} binds its pattern at run time`);
      }
    }
    // A `+` chain is judged once, as a whole, from its outermost `+`.
    if (isConcatenation(node) && !isConcatenation(node.parent)) {
      const operands = concatenationOperands(node);
      if (operands.some(isSqlLiteral)) {
        judge(operands.map(sqlSourceText).join(''));
        for (const operand of operands) {
          if (ts.isTemplateExpression(operand)) {
            operand.templateSpans.forEach((span) => visit(span.expression));
          } else if (!isSqlLiteral(operand)) {
            visit(operand);
          }
        }
        return;
      }
    }
    if (isSqlLiteral(node)) judge(sqlSourceText(node));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

describe('Worker runtime SQL: LIKE/GLOB patterns are literals within D1 limits', () => {
  it('writes every runtime LIKE/GLOB pattern as a literal of at most 50 bytes', () => {
    const problems = workerFiles.flatMap((filePath) =>
      runtimeSqlPatternProblems(filePath, fs.readFileSync(filePath, 'utf-8')).map(
        (problem) => `${repoPath(filePath)}: ${problem}`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it('flags patterns bound, concatenated or interpolated at run time, and Drizzle pattern operators', () => {
    const probe = (code: string) => runtimeSqlPatternProblems('probe.ts', code);
    expect(probe('db.prepare("SELECT id FROM users WHERE display_name LIKE ?");')).toEqual([
      'LIKE ? is not a literal pattern',
    ]);
    expect(probe('db.prepare("SELECT id FROM t WHERE n LIKE ? ESCAPE \'\\\\\'");')).toEqual([
      'LIKE ? is not a literal pattern',
    ]);
    expect(probe('where += ` AND item.title LIKE ${pattern}`;')).toEqual([
      `LIKE ${RUNTIME_VALUE} is not a literal pattern`,
    ]);
    expect(probe('sql`name GLOB ${glob}`;')).toEqual(['GLOB ? is not a literal pattern']);
    // In a `sql` tag a substitution is a bind parameter, whatever the keyword case.
    expect(probe('sql`select 1 from t where n like ${term}`;')).toEqual([
      'like ? is not a literal pattern',
    ]);
    expect(probe('orm.sql`where n like ${term}`;')).toEqual(['like ? is not a literal pattern']);
    // A run-time value inside the quotes, by substitution or by `+`, is still not a literal.
    expect(probe("db.prepare(`SELECT 1 FROM t WHERE n LIKE '%${term}%'`);")).toEqual([
      `LIKE '% ${RUNTIME_VALUE} %' is not a literal pattern`,
    ]);
    expect(probe(`db.prepare("SELECT 1 FROM t WHERE n LIKE '%" + term + "%'");`)).toEqual([
      `LIKE '% ${RUNTIME_VALUE} %' is not a literal pattern`,
    ]);
    expect(probe("const q = 'SELECT 1 FROM t WHERE n LIKE ' + term;")).toEqual([
      `LIKE ${RUNTIME_VALUE} is not a literal pattern`,
    ]);
    expect(probe("const q = 'SELECT 1 FROM t WHERE n LIKE ' + `'${term}'` + ' AND 1';")).toEqual([
      `LIKE ' ${RUNTIME_VALUE} ' is not a literal pattern`,
    ]);
    // A quote the SQL never closes is not a literal either.
    expect(probe('db.prepare("SELECT 1 FROM t WHERE n LIKE \'abc");')).toEqual([
      "LIKE 'abc is not a literal pattern",
    ]);
    expect(probe('db.prepare("SELECT 1 FROM t WHERE n LIKE \'" + term);')).toEqual([
      `LIKE ' ${RUNTIME_VALUE}  is not a literal pattern`,
    ]);
    expect(probe("db.prepare(\"SELECT 1 FROM t WHERE n LIKE '%' || ? || '%'\");")).toEqual([
      "LIKE '%' || … is not a literal pattern",
    ]);
    expect(probe(`db.prepare("SELECT 1 FROM t WHERE n GLOB '${'[0-9]'.repeat(11)}'");`)).toEqual([
      "GLOB pattern of 55 bytes exceeds D1's 50",
    ]);
    expect(probe("import { eq, like as matches, ilike } from 'drizzle-orm';")).toEqual([
      'like from drizzle-orm binds its pattern at run time',
      'ilike from drizzle-orm binds its pattern at run time',
    ]);
    expect(probe("import * as orm from 'drizzle-orm';")).toEqual([
      'import * as orm from drizzle-orm hides its pattern operators; import by name',
    ]);
    expect(probe("export { like as matches } from 'drizzle-orm';")).toEqual([
      'like from drizzle-orm binds its pattern at run time',
    ]);
    expect(
      probe('db.query.words.findMany({ where: (t, { like: matches }) => matches(t.title, p) });'),
    ).toEqual(['destructured like binds its pattern at run time']);
    expect(probe('const { ilike } = operators;')).toEqual([
      'destructured ilike binds its pattern at run time',
    ]);
    expect(probe("export * from 'drizzle-orm';")).toEqual([
      'export * from drizzle-orm passes its pattern operators on; export by name',
    ]);
    expect(probe("export * as orm from 'drizzle-orm';")).toEqual([
      'export * as orm from drizzle-orm hides its pattern operators; export by name',
    ]);
    // Lower-case SQL is read wherever the literal sits: entry point, cast, ternary, const.
    expect(probe("db.prepare('select id from t where n like ?');")).toEqual([
      'like ? is not a literal pattern',
    ]);
    expect(probe("db.prepare(('select 1 from t where n like ?1' as string));")).toEqual([
      'like ?1 is not a literal pattern',
    ]);
    expect(probe("const q = c ? 'select 1 from t where n Like ?' : 'select 1';")).toEqual([
      'Like ? is not a literal pattern',
    ]);
    expect(probe("const q = 'select 1 from t where n glob lower(?)'; db['prepare'](q);")).toEqual([
      'glob lower is not a literal pattern',
    ]);
    expect(probe("const q = `select 1 from t where n like '%${term}%'` satisfies string;")).toEqual(
      [`like '% ${RUNTIME_VALUE} %' is not a literal pattern`],
    );
    expect(probe("db.exec(('SELECT 1 FROM t WHERE n GLOB ' + pattern));")).toEqual([
      `GLOB ${RUNTIME_VALUE} is not a literal pattern`,
    ]);
    expect(probe('sql`select 1 from t where like(${pattern}, n)`;')).toEqual([
      "like(…) hides its pattern; write x like '<literal>'",
    ]);
    // Literal patterns, a pattern-free substring search, prose and comments pass.
    expect(
      probe(
        [
          'db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE \'sqlite_%\'");',
          "db.prepare(`SELECT 1 FROM t WHERE c GLOB '[A-Z][A-Z]' AND ${column} > ?`);",
          'db.prepare(`SELECT 1 FROM t WHERE instr(lower(${column}), lower(?)) > 0`);',
          "const note = 'looks like ' + name;",
          "logger.info('looks like ' + name);",
          'throw new Error(`${name} looks like a bot`);',
          "const hint = 'like: a, b, or like @bob, or like $5';",
          'const note = `looks like ${name}`;',
          "db.prepare('select id from t where n like \\'a%\\'');",
          "const sql = 'SELECT 1 FROM t WHERE c LIKE \\'abc%\\' AND id = ' + id;",
          '// n LIKE ? in a comment is not code',
        ].join('\n'),
      ),
    ).toEqual([]);
  });
});

/** A random-order read: the shape of a word draw that bypasses the shared draw. */
const RANDOM_ORDER_SQL = /\bORDER\s+BY\s+random\s*\(\s*\)/i;

describe('Worker word draws: one shared implementation', () => {
  it('draws game words only through the shared word draw, never with ORDER BY random()', () => {
    const offenders = getAllProductionFiles(workerGamesDir)
      .filter((filePath) => RANDOM_ORDER_SQL.test(fs.readFileSync(filePath, 'utf-8')))
      .map(repoPath);
    expect(offenders).toEqual([]);
  });

  it('recognizes a random-order read in any case and spacing', () => {
    for (const sql of [
      "SELECT word FROM decrypto_words WHERE status = 'active' ORDER BY random() LIMIT 8",
      'select word from t order  by RANDOM ( ) limit 1',
      'SELECT id FROM t\n ORDER BY\n random()',
    ]) {
      expect(RANDOM_ORDER_SQL.test(sql), sql).toBe(true);
    }
    expect(RANDOM_ORDER_SQL.test('SELECT id FROM t ORDER BY random_key')).toBe(false);
  });
});

describe('Worker request boundary: client objects are strict', () => {
  it('owns Cloudflare request metadata in one platform parser', () => {
    const metadataReaders = workerFiles
      .filter((filePath) => hasPropertyAccess(filePath, 'cf'))
      .map((filePath) => path.relative(process.cwd(), filePath));

    expect(metadataReaders).toEqual(['packages/api-worker/src/platform/http/requestMetadata.ts']);
    expect(getTopLevelProductionFiles(path.join(workerPlatformDir, 'http'))).toEqual([
      'apiPath.ts',
      'callDurableObject.ts',
      'jsonBody.ts',
      'rateLimit.ts',
      'requestMetadata.ts',
    ]);
  });

  it('uses permissive Zod objects only for external provider payloads', () => {
    const permissiveSchemaFiles = workerFiles
      .filter(hasZodObjectCall)
      .map((filePath) => path.relative(process.cwd(), filePath))
      .sort();

    expect(permissiveSchemaFiles).toEqual([
      'packages/api-worker/src/features/admin/providers/analyticsEngine.ts',
      'packages/api-worker/src/features/admin/providers/roomDiagnostics.ts',
      'packages/api-worker/src/features/admin/providers/workerAnalytics.ts',
      'packages/api-worker/src/features/auth/wechat/WeChatAuthProxy.ts',
      'packages/api-worker/src/features/feedback/githubWebhookSchemas.ts',
      'packages/api-worker/src/features/feedback/providers/github.ts',
      'packages/api-worker/src/games/fibking/wordProviders/gemini.ts',
      'packages/api-worker/src/games/fibking/wordProviders/tavily.ts',
      'packages/api-worker/src/platform/ai/structuredOutput.ts',
    ]);
  });

  const accountFiles = getAllProductionFiles(path.join(workerSrcDir, 'features', 'account'));
  it.each(accountFiles)('%s must not import game composition', (filePath) => {
    const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
    expect(imports.filter((specifier) => hasPathSegment(specifier, 'games'))).toEqual([]);
  });
});

describe('Layer boundary: shared room → game-specific code (forbidden)', () => {
  it('should find shared room files to check', () => {
    expect(sharedRoomFiles.length).toBeGreaterThan(0);
  });

  it.each(sharedRoomFiles)('%s must not import a game implementation', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter((specifier) => {
      if (specifier.startsWith('@/games/')) return true;
      if (specifier === GAME_ENGINE_PACKAGE) return true;
      if (!specifier.startsWith(`${GAME_ENGINE_PACKAGE}/`)) return false;
      return !isSharedGameEngineSpecifier(specifier);
    });
    expect(violations).toEqual([]);
  });

  const forbiddenGameSemanticIdentifiers =
    /\b(?:ActionResult|RoomCommandOutcome|RoomOperationResult|GameState|GameStatus|LocalGameState|RoleId|GameStore|campStats|roleRevealEffect|playerRoleRevealEffect|wolfVoteBadge|wolfRing|NightProgressIndicator|currentRoleName)\b/;

  it.each(sharedRoomFiles)('%s must use game-neutral room contracts', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    expect(content.match(forbiddenGameSemanticIdentifiers)).toBeNull();
  });
});

describe('Layer boundary: product components → game-specific code (forbidden)', () => {
  it('should find product component files to check', () => {
    expect(productComponentFiles.length).toBeGreaterThan(0);
  });

  it.each(productComponentFiles)('%s must not import a game implementation', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter((specifier) => {
      if (specifier.startsWith('@/games/')) return true;
      if (specifier === GAME_ENGINE_PACKAGE) return true;
      if (!specifier.startsWith(`${GAME_ENGINE_PACKAGE}/`)) return false;
      return !isSharedGameEngineSpecifier(specifier);
    });
    expect(violations).toEqual([]);
  });
});

describe('Layer boundary: game modules are isolated', () => {
  const gameRoots = [
    {
      layer: 'client',
      root: gamesDir,
      compositionDirectories: ['__tests__', 'model'],
    },
    { layer: 'engine', root: engineGamesDir, compositionDirectories: [] },
    { layer: 'worker', root: workerGamesDir, compositionDirectories: ['__tests__'] },
  ];

  it.each(gameRoots)(
    '$layer defines exactly one concrete directory per canonical game',
    ({ root, compositionDirectories }) => {
      const compositionDirectorySet = new Set<string>(compositionDirectories);
      const concreteDirectories = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !compositionDirectorySet.has(entry.name))
        .map((entry) => entry.name)
        .sort();

      expect(concreteDirectories).toEqual([...GAME_TYPES].sort());

      for (const gameType of GAME_TYPES) {
        expect(getAllProductionFiles(path.join(root, gameType)).length).toBeGreaterThan(0);
      }
    },
  );

  for (const { layer, root } of gameRoots) {
    for (const gameType of GAME_TYPES) {
      const files = getAllProductionFiles(path.join(root, gameType));
      it.each(files)(`${layer} ${gameType}: %s must not import another game`, (filePath) => {
        const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
        const otherGameTypes = GAME_TYPES.filter((candidate) => candidate !== gameType);
        const offenders = imports.filter((specifier) =>
          otherGameTypes.some((otherGameType) => specifier.split('/').includes(otherGameType)),
        );
        expect(offenders).toEqual([]);
      });
    }
  }
});

describe('Client ownership: game-specific modules stay in game slices', () => {
  it('does not restore a game-owned facade abstraction', () => {
    const offenders = getAllProductionFiles(gamesDir).flatMap((filePath) => {
      const relativePath = repoPath(filePath);
      const identifiers = getIdentifierNames(filePath).filter((name) => /facade/i.test(name));
      const fileViolation = /facade/i.test(path.basename(filePath)) ? [relativePath] : [];
      return [...fileViolation, ...identifiers.map((name) => `${relativePath}:${name}`)];
    });

    expect(offenders).toEqual([]);
  });
});

describe('Client ownership: horizontal catch-all roots stay empty', () => {
  const removedCatchAllRoots = ['hooks', 'lib', 'services/feature'];

  it.each(removedCatchAllRoots)('%s must not own production modules', (relativePath) => {
    expect(getAllProductionFiles(path.join(srcDir, relativePath))).toEqual([]);
  });
});

describe('Client storage ownership', () => {
  it('touches Web Storage only from the infrastructure storage primitive', () => {
    const consumers = srcFiles.filter((filePath) =>
      /\b(?:localStorage|sessionStorage)\s*\./.test(fs.readFileSync(filePath, 'utf-8')),
    );

    // The mini-program claim nonce is read before any service exists, on the WeChat entry path.
    expect(consumers.map(repoPath).sort()).toEqual([
      'packages/web/src/platform/storage/localStorage.ts',
      'packages/web/src/utils/miniProgram.ts',
    ]);
  });

  it('keeps direct local-storage access inside service or platform ownership', () => {
    const consumers = srcFiles.filter((filePath) =>
      getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8')).some(
        (specifier) =>
          webImportPath(filePath, specifier) === path.join(srcDir, 'platform/storage/localStorage'),
      ),
    );
    const offenders = consumers.filter((filePath) => {
      const segments = path.relative(srcDir, filePath).split(path.sep);
      return segments[0] !== 'platform' && !segments.includes('services');
    });

    expect(offenders.map(repoPath)).toEqual([]);
  });
});

describe('Client room creation ownership', () => {
  const concreteGameFiles = GAME_TYPES.flatMap((gameType) =>
    getAllProductionFiles(path.join(gamesDir, gameType)),
  );
  const applicationCreationModules = [
    '@/features/room/services/RoomCreationIntentStore',
    '@/features/room/services/RoomCreationService',
    '@/services/cloudflare/CFRoomDirectoryService',
  ];

  it.each(concreteGameFiles)(
    '%s must create rooms through the shared React controller',
    (filePath) => {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      const violations = imports.filter((specifier) =>
        applicationCreationModules.includes(specifier),
      );

      expect(violations).toEqual([]);
    },
  );

  it('composes the room creation application service only at the app root', () => {
    // Each source file is read and parsed once, then matched against every creation module.
    const sourceImports = srcFiles.map((filePath) => ({
      filePath,
      specifiers: new Set(getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'))),
    }));
    for (const moduleSpecifier of applicationCreationModules) {
      const consumers = sourceImports
        .filter(({ specifiers }) => specifiers.has(moduleSpecifier))
        .map(({ filePath }) => filePath);
      const expected =
        moduleSpecifier === '@/features/room/services/RoomCreationIntentStore'
          ? [
              'packages/web/src/app/services.ts',
              'packages/web/src/features/room/services/RoomCreationService.ts',
            ]
          : ['packages/web/src/app/services.ts'];

      expect(consumers.map((filePath) => path.relative(process.cwd(), filePath)).sort()).toEqual(
        expected,
      );
    }
  });

  it('keeps direct room-directory creation inside the application service', () => {
    const consumers = srcFiles.filter((filePath) =>
      /\broomDirectory\s*\.\s*createRoom\s*\(/.test(fs.readFileSync(filePath, 'utf-8')),
    );

    expect(consumers.map(repoPath)).toEqual([
      'packages/web/src/features/room/services/RoomCreationService.ts',
    ]);
  });
});

describe('Client ownership: Home and root navigation stay game-neutral', () => {
  const genericHostFiles = [
    ...getAllProductionFiles(path.join(routesDir, 'home')),
    ...getAllProductionFiles(path.join(routesDir, 'games')),
    ...getAllProductionFiles(path.join(routesDir, 'room')),
    ...getAllProductionFiles(path.join(routesDir, 'game')),
    ...getAllProductionFiles(path.join(srcDir, 'features', 'navigation')),
    ...getAllProductionFiles(path.join(srcDir, 'app')),
    ...getAllProductionFiles(path.join(gamesDir, 'model')),
  ];

  it.each(genericHostFiles)('%s must not import a concrete game implementation', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter(
      (specifier) =>
        GAME_TYPES.some(
          (gameType) =>
            specifier.startsWith(`@/games/${gameType}`) ||
            specifier.startsWith(`@game-judge/game-engine/games/${gameType}`),
        ) || specifier.startsWith('@game-judge/game-engine/models/'),
    );
    expect(violations).toEqual([]);
  });

  it.each(genericHostFiles)('%s must not branch on a literal game type', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    for (const gameType of GAME_TYPES) {
      expect(content).not.toMatch(new RegExp(`['"]${gameType}['"]`));
    }
  });

  it('composes multiple concrete client games only in the two exhaustive catalogs', () => {
    const multiGameConsumers = srcFiles.filter((filePath) => {
      const imports = getModuleSpecifiers(filePath, fs.readFileSync(filePath, 'utf-8'));
      const importedGames = GAME_TYPES.filter((gameType) =>
        imports.some((specifier) => specifier.split('/').includes(gameType)),
      );
      return importedGames.length > 1;
    });

    // catalog.ts holds Home entries; clientModules.tsx holds the room module factories.
    const catalogs = [
      'packages/web/src/games/catalog.ts',
      'packages/web/src/games/clientModules.tsx',
    ];
    expect(multiGameConsumers.map(repoPath).filter((file) => !catalogs.includes(file))).toEqual([]);
  });
});

describe('Client ownership: generic audio stays game-neutral', () => {
  it('keeps Werewolf narration out of the platform AudioService', () => {
    const filePath = path.join(servicesDir, 'infra', 'AudioService.ts');
    const content = fs.readFileSync(filePath, 'utf-8');
    const gameEngineViolations = getModuleSpecifiers(filePath, content).filter(
      (specifier) =>
        specifier === GAME_ENGINE_PACKAGE ||
        (specifier.startsWith(`${GAME_ENGINE_PACKAGE}/`) &&
          !isSharedGameEngineSpecifier(specifier)),
    );

    expect(content).not.toMatch(/\bRoleId\b|playRole|playNight|preloadForRoles|AUDIO_REGISTRY/);
    expect(gameEngineViolations).toEqual([]);
  });
});

describe('Client ownership: RoomLink has one implementation', () => {
  it('defines exactly one RoomLink implementation in production client code', () => {
    const implementations = srcFiles.filter((filePath) =>
      /\bclass\s+RoomLinkImpl\b/.test(fs.readFileSync(filePath, 'utf-8')),
    );

    expect(implementations.map(repoPath)).toEqual([
      'packages/web/src/platform/realtime/RoomLink.ts',
    ]);
  });

  it('is instantiated only by the production room-link factory and its test harness', () => {
    const constructors = srcFiles.filter((filePath) =>
      /\bnew\s+RoomLinkImpl\b/.test(fs.readFileSync(filePath, 'utf-8')),
    );

    expect(constructors.map(repoPath).sort()).toEqual([
      'packages/web/src/platform/realtime/RoomLinkFactory.ts',
      'packages/web/src/test-utils/roomLink.ts',
    ]);
  });
});

describe('Production types: no ordinary assertions', () => {
  it('detects both assertion syntaxes while allowing const assertions', () => {
    const fixturePath = path.join(process.cwd(), 'ordinary-assertion-fixture.ts');
    const fixture = [
      'const first = value as string;',
      'const second = <string>value;',
      'const allowed = value as const;',
    ].join('\n');

    expect(getOrdinaryTypeAssertions(fixturePath, fixture)).toEqual([
      'ordinary-assertion-fixture.ts:1',
      'ordinary-assertion-fixture.ts:2',
    ]);
  });

  it('allows only const assertions across all runtime packages', () => {
    const violations = [...srcFiles, ...gameEngineFiles, ...workerFiles].flatMap((filePath) =>
      getOrdinaryTypeAssertions(filePath),
    );

    expect(violations).toEqual([]);
  });
});

describe('Client composition: one game-neutral catalog provider', () => {
  const compositionRootFiles = [
    path.join(srcDir, 'main.tsx'),
    ...getAllProductionFiles(path.join(srcDir, 'app')),
  ];

  it.each(compositionRootFiles)('%s must not import a concrete game module', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getModuleSpecifiers(filePath, content).filter(
      (specifier) =>
        specifier.startsWith('@/games/') &&
        specifier !== '@/games/catalog' &&
        specifier !== '@/games/clientModules' &&
        !specifier.startsWith('@/games/model/'),
    );
    expect(violations).toEqual([]);
  });

  it('does not define a provider or React context inside a concrete game slice', () => {
    const concreteGameFiles = getAllProductionFiles(gamesDir).filter((filePath) => {
      const relativePath = path.relative(gamesDir, filePath);
      return relativePath.split(path.sep).length > 1;
    });
    const offenders = concreteGameFiles.filter((filePath) => {
      const content = fs.readFileSync(filePath, 'utf-8');
      return /\bcreateContext\s*[<(]|\b[A-Z]\w*GameProvider\b/.test(content);
    });

    expect(offenders.map(repoPath)).toEqual([]);
  });
});

// ─── Rule 3: routes/ must call feature APIs instead of infrastructure ────────

describe('Layer boundary: routes → services runtime imports (forbidden)', () => {
  it('should find route files to check', () => {
    expect(routesFiles.length).toBeGreaterThan(0);
  });

  it.each(routesFiles)('%s must not runtime import services/', (filePath) => {
    const content = fs.readFileSync(filePath, 'utf-8');
    const violations = getRuntimeModuleSpecifiers(filePath, content).filter((specifier) =>
      specifier.startsWith('@/services/'),
    );

    expect(violations).toEqual([]);
  });
});

describe('Room seat taps: in-game adjudication is the shared resolveRoomInGameSeatTap', () => {
  const consumerPaths = ['features/room/controllers/createRoomSeatPressHandler.ts'];

  it.each(consumerPaths)(
    '%s routes in-game taps through the shared adjudicator',
    (relativePath) => {
      const source = fs.readFileSync(path.join(srcDir, relativePath), 'utf-8');
      expect(source).toContain('resolveRoomInGameSeatTap(');
    },
  );

  // Every game executes seat presses through the shared handler. Games whose
  // profiles are lobby-only sit on useRoomSetupController; games that keep
  // profiles open through play (werewolf baseline) own their capability set
  // over the shared roster controller and open profiles from inGameAction.
  const setupControllerGames: Partial<Record<GameType, string>> = {
    avalon: 'games/avalon/room/hooks/useAvalonRoomState.ts',
    storyrelay: 'games/storyrelay/room/hooks/useStoryRelayRoomState.ts',
    drawguess: 'games/drawguess/room/hooks/useDrawGuessRoomState.ts',
    decrypto: 'games/decrypto/room/hooks/useDecryptoRoomState.ts',
    drawbluff: 'games/drawbluff/room/hooks/useDrawbluffRoomState.ts',
    pictionary: 'games/pictionary/room/hooks/usePictionaryRoomState.ts',
    spotmatch: 'games/spotmatch/room/hooks/useSpotmatchRoomState.ts',
    secrethitler: 'games/secrethitler/room/hooks/useSecrethitlerRoomState.ts',
    forehead: 'games/forehead/room/hooks/useForeheadRoomState.ts',
  };
  const rosterControllerGames: Partial<Record<GameType, string>> = {
    fibking: 'games/fibking/room/hooks/useFibRoomState.ts',
    undercover: 'games/undercover/room/hooks/useUndercoverRoomState.ts',
    werewolf: 'games/werewolf/room/hooks/useWerewolfRoomState.ts',
  };

  // Games without numbered seats have no seat presses: participation is a seatless
  // join expressed by the game's own view, never through the shared seat handler.
  const seatlessGames: Partial<Record<GameType, string>> = {
    toolbox: 'games/toolbox/room/useToolboxRoomState.ts',
  };

  it('assigns every game exactly one seat-press composition', () => {
    expect(
      [
        ...Object.keys(setupControllerGames),
        ...Object.keys(rosterControllerGames),
        ...Object.keys(seatlessGames),
      ].sort(),
    ).toEqual([...GAME_TYPES].sort());
  });

  it('seatless games never route through the shared seat-press handler', () => {
    for (const relativePath of Object.values(seatlessGames)) {
      const source = fs.readFileSync(path.join(srcDir, relativePath), 'utf-8');
      expect(source).not.toContain('createRoomSeatPressHandler(');
    }
  });

  it('lobby-profile games delegate setup and seat presses to shared controllers', () => {
    for (const gameType of GAME_TYPES) {
      const relativePath = setupControllerGames[gameType];
      if (relativePath === undefined) continue;
      const source = fs.readFileSync(path.join(srcDir, relativePath), 'utf-8');
      expect(source).toContain('createRoomSeatPressHandler(');
      expect(source).toContain('useRoomSetupController(');
    }
  });

  it('in-play-profile games keep profiles open over the shared roster controller', () => {
    for (const gameType of GAME_TYPES) {
      const relativePath = rosterControllerGames[gameType];
      if (relativePath === undefined) continue;
      const source = fs.readFileSync(path.join(srcDir, relativePath), 'utf-8');
      expect(source).toContain('useRoomRosterController(');
      expect(source).toContain('createRoomSeatPressHandler(');
      expect(source).toMatch(/inGameAction/);
    }
  });

  it('the shared setup controller composes the shared roster controller', () => {
    const source = fs.readFileSync(
      path.join(srcDir, 'features/room/controllers/useRoomSetupController.ts'),
      'utf-8',
    );
    expect(source).toContain('useRoomRosterController(');
  });
});

describe('Client composition: the React root reports every error', () => {
  const mainPath = path.join(srcDir, 'main.tsx');
  /** React's root factories, each with the position of its options argument. */
  const ROOT_FACTORY_OPTIONS_INDEX = new Map([
    ['createRoot', 1],
    ['hydrateRoot', 2],
  ]);

  /** A call that creates a React root, with the position of its options argument. */
  interface RootCall {
    readonly call: ts.CallExpression;
    readonly optionsIndex: number;
  }

  /**
   * The calls in `sourceFile` that create a React root: a `createRoot` / `hydrateRoot` imported
   * by name from `react-dom/client` under any local name and called directly, or called off a
   * namespace import of it. Any other way to reach the module (a default import, a re-export,
   * `require`, a dynamic `import()`) or the factories (a namespace or factory binding used other
   * than as such a call) would hide a root, so it fails fast.
   */
  function findRootCalls(sourceFile: ts.SourceFile): RootCall[] {
    const file = repoPath(sourceFile.fileName);
    function fail(what: string): never {
      throw new Error(`[FAIL-FAST] ${file} ${what}; import createRoot by name and call it`);
    }
    const isReactDomClient = (node: ts.Node | undefined): boolean =>
      node !== undefined && ts.isStringLiteral(node) && node.text === 'react-dom/client';
    const factories = new Map<string, number>();
    const namespaces = new Set<string>();
    const bindingNames = new Set<ts.Identifier>();
    for (const statement of sourceFile.statements) {
      if (ts.isExportDeclaration(statement) && isReactDomClient(statement.moduleSpecifier)) {
        fail('re-exports react-dom/client');
      }
      if (!ts.isImportDeclaration(statement) || !isReactDomClient(statement.moduleSpecifier)) {
        continue;
      }
      const clause = statement.importClause;
      if (clause === undefined) continue;
      if (clause.name !== undefined) fail('default-imports react-dom/client');
      const bindings = clause.namedBindings;
      if (bindings === undefined) continue;
      if (ts.isNamespaceImport(bindings)) {
        namespaces.add(bindings.name.text);
        bindingNames.add(bindings.name);
        continue;
      }
      for (const element of bindings.elements) {
        const optionsIndex = ROOT_FACTORY_OPTIONS_INDEX.get(
          (element.propertyName ?? element.name).text,
        );
        if (optionsIndex !== undefined) {
          factories.set(element.name.text, optionsIndex);
          bindingNames.add(element.name);
        }
      }
    }
    /** A name that only labels a member (`x.name`, `{ name: … }`), never a binding's use. */
    const isMemberName = (node: ts.Identifier): boolean => {
      const parent = node.parent;
      return (
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        ((ts.isPropertyAssignment(parent) ||
          ts.isPropertyDeclaration(parent) ||
          ts.isPropertySignature(parent) ||
          ts.isMethodDeclaration(parent)) &&
          parent.name === node)
      );
    };
    const calls: RootCall[] = [];
    function visit(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
        isReactDomClient(node.arguments[0])
      ) {
        fail('loads react-dom/client at run time');
      }
      if (ts.isIdentifier(node) && !bindingNames.has(node) && !isMemberName(node)) {
        const parent = node.parent;
        const factoryIndex = factories.get(node.text);
        if (factoryIndex !== undefined) {
          if (!ts.isCallExpression(parent) || parent.expression !== node) {
            fail(`uses ${node.text} other than by calling it`);
          }
          calls.push({ call: parent, optionsIndex: factoryIndex });
        } else if (namespaces.has(node.text)) {
          if (!ts.isPropertyAccessExpression(parent) || parent.expression !== node) {
            fail(`uses the react-dom/client namespace ${node.text} other than by member`);
          }
          const optionsIndex = ROOT_FACTORY_OPTIONS_INDEX.get(parent.name.text);
          if (optionsIndex !== undefined) {
            const call = parent.parent;
            if (!ts.isCallExpression(call) || call.expression !== parent) {
              fail(`uses ${node.text}.${parent.name.text} other than by calling it`);
            }
            calls.push({ call, optionsIndex });
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sourceFile);
    return calls;
  }

  it('creates the one React root in main.tsx', () => {
    // Every way to reach a root factory names the module, so only files that do are parsed.
    const roots = srcFiles
      .filter((filePath) => fs.readFileSync(filePath, 'utf-8').includes('react-dom/client'))
      .flatMap((filePath) =>
        findRootCalls(parseSourceFile(filePath)).map(() => repoPath(filePath)),
      );

    expect(roots).toEqual([repoPath(mainPath)]);
  });

  /**
   * Whether `sourceFile`'s one React root is created with the logger's root error callbacks:
   * its options argument (second for `createRoot`, third for `hydrateRoot`) is the local name `reactRootErrorCallbacks` is imported under from
   * `@/utils/logger`. A missing root, options or import fails fast, naming what is missing.
   */
  function passesRootErrorCallbacks(sourceFile: ts.SourceFile): boolean {
    const file = repoPath(sourceFile.fileName);
    const [root] = findRootCalls(sourceFile);
    if (root === undefined) throw new Error(`[FAIL-FAST] ${file} creates no React root`);
    const options = root.call.arguments[root.optionsIndex];
    if (options === undefined) {
      throw new Error(`[FAIL-FAST] ${file} creates its React root with no options`);
    }
    const callbacksImport = sourceFile.statements
      .filter(
        (statement): statement is ts.ImportDeclaration =>
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === '@/utils/logger',
      )
      .flatMap((statement) => {
        const bindings = statement.importClause?.namedBindings;
        return bindings !== undefined && ts.isNamedImports(bindings) ? bindings.elements : [];
      })
      .find((element) => (element.propertyName ?? element.name).text === 'reactRootErrorCallbacks');
    if (callbacksImport === undefined) {
      throw new Error(
        `[FAIL-FAST] ${file} does not import reactRootErrorCallbacks from @/utils/logger`,
      );
    }
    return ts.isIdentifier(options) && options.text === callbacksImport.name.text;
  }

  it('passes the logger root error callbacks to that root', () => {
    expect(passesRootErrorCallbacks(parseSourceFile(mainPath))).toBe(true);
  });

  const probe = (code: string) => parseSourceFile(path.join(srcDir, 'probe.tsx'), code);

  it.each([
    ['a renamed import', "import { createRoot as mount } from 'react-dom/client';\nmount(el);"],
    ['a namespace import', "import * as RDC from 'react-dom/client';\nRDC.createRoot(el);"],
    ['hydrateRoot', "import { hydrateRoot } from 'react-dom/client';\nhydrateRoot(el, app);"],
  ])('counts a root created through %s', (_name, code) => {
    expect(findRootCalls(probe(code))).toHaveLength(1);
  });

  it('ignores a member that shares a factory’s name', () => {
    expect(
      findRootCalls(
        probe(
          "import { createRoot } from 'react-dom/client';\nconst api = { createRoot: 1 };\napi.createRoot;\ncreateRoot(el);",
        ),
      ),
    ).toHaveLength(1);
  });

  it('ignores a createRoot that is not React’s', () => {
    expect(findRootCalls(probe("import { createRoot } from './other';\ncreateRoot(el);"))).toEqual(
      [],
    );
  });

  it.each([
    ['a default import', "import ReactDOM from 'react-dom/client';\nReactDOM.createRoot(el);"],
    ['require', "const RDC = require('react-dom/client');\nRDC.createRoot(el);"],
    ['a dynamic import', "const RDC = await import('react-dom/client');\nRDC.createRoot(el);"],
    ['a re-export', "export { createRoot } from 'react-dom/client';"],
    [
      'a computed namespace member',
      "import * as RDC from 'react-dom/client';\nRDC['createRoot'](el);",
    ],
    [
      'a destructured namespace',
      "import * as RDC from 'react-dom/client';\nconst { createRoot } = RDC;\ncreateRoot(el);",
    ],
    [
      'a factory passed on',
      "import { createRoot } from 'react-dom/client';\nconst mount = createRoot;\nmount(el);",
    ],
    [
      'a namespace factory passed on',
      "import * as RDC from 'react-dom/client';\nconst mount = RDC.createRoot;\nmount(el);",
    ],
  ])('fails fast on %s of react-dom/client', (_name, code) => {
    expect(() => findRootCalls(probe(code))).toThrow('[FAIL-FAST]');
  });

  const ROOT = "import { createRoot } from 'react-dom/client';\n";
  it.each([
    [
      'the callbacks under their own name',
      "import { reactRootErrorCallbacks } from '@/utils/logger';\ncreateRoot(el, reactRootErrorCallbacks);",
      true,
    ],
    [
      'the callbacks under a local name',
      "import { reactRootErrorCallbacks as rootCallbacks } from '@/utils/logger';\ncreateRoot(el, rootCallbacks);",
      true,
    ],
    [
      'another export under the callbacks’ name',
      "import { log as reactRootErrorCallbacks, reactRootErrorCallbacks as real } from '@/utils/logger';\ncreateRoot(el, reactRootErrorCallbacks);",
      false,
    ],
    [
      'the callbacks as hydrateRoot’s options',
      "import { hydrateRoot } from 'react-dom/client';\nimport { reactRootErrorCallbacks } from '@/utils/logger';\nhydrateRoot(el, app, reactRootErrorCallbacks);",
      true,
    ],
    [
      'a spread that overrides a callback',
      "import { reactRootErrorCallbacks } from '@/utils/logger';\ncreateRoot(el, { ...reactRootErrorCallbacks, onCaughtError: undefined });",
      false,
    ],
  ])('reads %s', (_name, code, passes) => {
    expect(passesRootErrorCallbacks(probe(ROOT + code))).toBe(passes);
  });

  it.each([
    ['no options', "import { reactRootErrorCallbacks } from '@/utils/logger';\ncreateRoot(el);"],
    ['no callbacks import', "import { log } from '@/utils/logger';\ncreateRoot(el, log);"],
  ])('fails fast on a root with %s', (_name, code) => {
    expect(() => passesRootErrorCallbacks(probe(ROOT + code))).toThrow('[FAIL-FAST]');
  });
});

describe('Room narration: step interactions read the room narration state', () => {
  const templatesDir = path.join(process.cwd(), 'scripts', 'lib', 'new-game', 'templates');
  /**
   * The only expressions a `narration` input may be built from: each game's room state hook reads
   * the room's authoritative playback flag and the host's resume gate, and the game's night
   * interaction hook relays the input it received.
   */
  const NARRATION_FLAG_SOURCES: Readonly<Record<string, string>> = {
    isAudioPlaying: 'state.isAudioPlaying',
    isResumeDue: 'audioResume.isDue',
  };
  const NARRATION_RELAY = 'input.narration';

  /** Production template sources (`*.ts.tmpl`, `*.tsx.tmpl`) outside test folders. */
  function getProductionTemplateFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        return entry.name === '__tests__' ? [] : getProductionTemplateFiles(fullPath);
      }
      return /\.tsx?\.tmpl$/.test(entry.name) && !entry.name.includes('.test.') ? [fullPath] : [];
    });
  }

  /** Every `narration` property written in an object literal, shorthand included. */
  function findNarrationProperties(
    sourceFile: ts.SourceFile,
  ): (ts.PropertyAssignment | ts.ShorthandPropertyAssignment)[] {
    const properties: (ts.PropertyAssignment | ts.ShorthandPropertyAssignment)[] = [];
    const visit = (node: ts.Node): void => {
      if (
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        ts.isIdentifier(node.name) &&
        node.name.text === 'narration'
      ) {
        properties.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return properties;
  }

  /** Whether a `narration: { … }` literal sets exactly the two flags from the room's state. */
  function readsRoomNarration(literal: ts.ObjectLiteralExpression, file: ts.SourceFile): boolean {
    const written = literal.properties.map((property) =>
      ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)
        ? [property.name.text, property.initializer.getText(file)]
        : [property.getText(file), null],
    );
    const expected = Object.entries(NARRATION_FLAG_SOURCES);
    return (
      written.length === expected.length &&
      expected.every(([flag, source]) =>
        written.some(([name, value]) => name === flag && value === source),
      )
    );
  }

  /** The `narration` inputs built from anything other than the room's narration state. */
  function foreignNarrationInputs(sourceFile: ts.SourceFile): string[] {
    const file = repoPath(sourceFile.fileName);
    return findNarrationProperties(sourceFile).flatMap((property) => {
      if (ts.isPropertyAssignment(property)) {
        const value = property.initializer;
        if (ts.isObjectLiteralExpression(value) && readsRoomNarration(value, sourceFile)) return [];
        if (value.getText(sourceFile) === NARRATION_RELAY) return [];
      }
      const { line } = sourceFile.getLineAndCharacterOfPosition(property.getStart(sourceFile));
      return [`${file}:${line + 1} ${property.getText(sourceFile)}`];
    });
  }

  function parseScannedFile(filePath: string, text?: string): ts.SourceFile {
    return ts.createSourceFile(
      filePath,
      text ?? fs.readFileSync(filePath, 'utf-8'),
      ts.ScriptTarget.Latest,
      true,
      /\.tsx(\.tmpl)?$/.test(filePath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
  }

  const scannedFiles = [
    ...getAllProductionFiles(gamesDir),
    ...getProductionTemplateFiles(templatesDir),
  ];

  it('finds the narration wiring of every narrated game and the template', () => {
    const wired = scannedFiles
      .filter((filePath) => findNarrationProperties(parseScannedFile(filePath)).length > 0)
      .map(repoPath);
    expect(wired).toEqual(
      expect.arrayContaining([
        'packages/web/src/games/avalon/room/hooks/useAvalonRoomState.ts',
        'packages/web/src/games/avalon/room/hooks/useAvalonNightInteraction.ts',
        'packages/web/src/games/secrethitler/room/hooks/useSecrethitlerRoomState.ts',
        'packages/web/src/games/secrethitler/room/hooks/useSecrethitlerNightInteraction.ts',
        'packages/web/src/games/werewolf/room/hooks/useWerewolfRoomState.ts',
        'packages/web/src/games/werewolf/room/hooks/useWerewolfNightInteraction.ts',
        'scripts/lib/new-game/templates/game/packages/web/src/games/__GAME_ID__/room/hooks/use__GAME_PASCAL__RoomState.ts.tmpl',
      ]),
    );
  });

  it('builds every narration input from the room narration state', () => {
    expect(
      scannedFiles.flatMap((filePath) => foreignNarrationInputs(parseScannedFile(filePath))),
    ).toEqual([]);
  });

  it.each([
    [
      'the room state',
      'narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },',
      [],
    ],
    [
      'the room state in either order',
      'narration: { isResumeDue: audioResume.isDue, isAudioPlaying: state.isAudioPlaying },',
      [],
    ],
    ['a relayed input', 'narration: input.narration,', []],
    [
      'a literal playing flag',
      'narration: { isAudioPlaying: false, isResumeDue: audioResume.isDue },',
      ['probe.ts:1 narration: { isAudioPlaying: false, isResumeDue: audioResume.isDue }'],
    ],
    [
      'a literal resume flag',
      'narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: true },',
      ['probe.ts:1 narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: true }'],
    ],
    [
      'a negated number',
      'narration: { isAudioPlaying: !1, isResumeDue: audioResume.isDue },',
      ['probe.ts:1 narration: { isAudioPlaying: !1, isResumeDue: audioResume.isDue }'],
    ],
    [
      'a shorthand flag',
      'narration: { isAudioPlaying, isResumeDue: audioResume.isDue },',
      ['probe.ts:1 narration: { isAudioPlaying, isResumeDue: audioResume.isDue }'],
    ],
    [
      'a spread',
      'narration: { ...IDLE, isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue },',
      [
        'probe.ts:1 narration: { ...IDLE, isAudioPlaying: state.isAudioPlaying, isResumeDue: audioResume.isDue }',
      ],
    ],
    ['a constant', 'narration: NARRATION_IDLE,', ['probe.ts:1 narration: NARRATION_IDLE']],
    ['a shorthand input', 'narration,', ['probe.ts:1 narration']],
  ])('judges %s', (_name, property, expected) => {
    const probe = parseScannedFile(
      path.join(process.cwd(), 'probe.ts'),
      `useStepInteraction({ ${property} });`,
    );
    expect(foreignNarrationInputs(probe)).toEqual(expected);
  });
});
