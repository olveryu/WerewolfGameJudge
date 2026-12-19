/**
 * Contract: the shared assistant is bounded only by the screen (user ruling 2026-12-02:
 * 「我的小助手，不需要被限制，永远不会被挤开。我想放哪里就哪里。」) and knows no game.
 *
 * ESLint (`no-restricted-imports` for `features/assistant/` and `services/assistant/`) stops the
 * imports at edit time; this test resolves every import the TypeScript AST sees (alias, relative,
 * dynamic, type-only) to its file, and pins what ESLint does not see: measuring another surface,
 * the avoidance channel's return, and the exact shape of the one bound.
 */

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

import { getModuleSpecifiers } from '@game-judge/game-engine/platform/__tests__/moduleSpecifiers';
import ts from 'typescript';

import {
  type BubblePosition,
  clampToScreen,
  type ScreenBounds,
} from '@/features/assistant/model/bubbleLayout';

const WEB_SRC = join(import.meta.dirname, '../../..');
const REPO_ROOT = join(WEB_SRC, '../../..');
const ENGINE_SRC = join(REPO_ROOT, 'packages/game-engine/src');
const ASSISTANT_DIRS = [join(WEB_SRC, 'features/assistant'), join(WEB_SRC, 'services/assistant')];

function sourceFiles(dir: string, extensions: readonly string[]): string[] {
  return readdirSync(dir).flatMap((entry) => {
    if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) return [];
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path, extensions);
    return extensions.some((extension) => entry.endsWith(extension)) ? [path] : [];
  });
}

const productionSources = ASSISTANT_DIRS.flatMap((dir) => sourceFiles(dir, ['.ts', '.tsx']))
  .filter((file) => !file.includes('__tests__'))
  .map((path) => ({ path, file: relative(WEB_SRC, path), text: readFileSync(path, 'utf-8') }));

/** The source path an import names, or null for a third-party package. */
function resolveImport(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('.')) return resolve(dirname(fromFile), specifier);
  if (specifier.startsWith('@/')) return join(WEB_SRC, specifier.slice('@/'.length));
  const engine = '@game-judge/game-engine/';
  if (specifier.startsWith(engine)) return join(ENGINE_SRC, specifier.slice(engine.length));
  return null;
}

const FORBIDDEN_ROOTS = [
  join(WEB_SRC, 'features/room'),
  join(WEB_SRC, 'games'),
  join(ENGINE_SRC, 'games'),
];
/** The shared registry declares which games have an assistant. */
const ALLOWED_GAME_PATHS = [join(ENGINE_SRC, 'games/registry')];

function isInside(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

function forbiddenImports(files: typeof productionSources): string[] {
  return files.flatMap(({ path, file, text }) =>
    getModuleSpecifiers(path, text)
      .filter((specifier) => {
        const target = resolveImport(path, specifier);
        if (target === null || ALLOWED_GAME_PATHS.includes(target)) return false;
        return FORBIDDEN_ROOTS.some((root) => isInside(target, root));
      })
      .map((specifier) => `${file} -> ${specifier}`),
  );
}

/** Every DOM read that measures, finds or observes a surface. */
const MEASURING_MEMBERS = new Set([
  'offsetWidth',
  'offsetHeight',
  'offsetTop',
  'offsetLeft',
  'offsetParent',
  'clientWidth',
  'clientHeight',
  'clientTop',
  'clientLeft',
  'scrollWidth',
  'scrollHeight',
  'scrollTop',
  'scrollLeft',
  'scrollTo',
  'scrollBy',
  'scrollIntoView',
  'getBoundingClientRect',
  'getClientRects',
  'getComputedStyle',
  'querySelector',
  'querySelectorAll',
  'getElementById',
  'getElementsByClassName',
  'getElementsByTagName',
  'getElementsByName',
  'elementFromPoint',
  'elementsFromPoint',
  'closest',
  'activeElement',
  'setPointerCapture',
  'visualViewport',
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'matchMedia',
]);
const MEASURING_GLOBALS = new Set([
  'ResizeObserver',
  'IntersectionObserver',
  'MutationObserver',
  'getComputedStyle',
  'matchMedia',
  'visualViewport',
  'innerWidth',
  'innerHeight',
]);

/**
 * The assistant's own surfaces and the screen it is bounded by, by file and receiver. Anything
 * else would read another surface's position or size, which the ruling forbids.
 */
const ALLOWED_MEASUREMENTS = new Set([
  // Its own message list: follow the newest message unless the user scrolled up.
  'features/assistant/components/AssistantWindow.tsx: list.scrollHeight',
  'features/assistant/components/AssistantWindow.tsx: list.scrollTop',
  'features/assistant/components/AssistantWindow.tsx: list.clientHeight',
  'features/assistant/components/AssistantWindow.tsx: listRef.current.scrollTo',
  'features/assistant/components/AssistantWindow.tsx: listRef.current.scrollHeight',
  // The on-screen keyboard: the window sits above it.
  'features/assistant/hooks/useKeyboardHeight.ts: window.visualViewport',
  'features/assistant/hooks/useKeyboardHeight.ts: window.innerHeight',
  'features/assistant/hooks/useKeyboardHeight.ts: viewport.offsetTop',
  // The screen and its safe-area insets: the bubble's one bound.
  'features/assistant/hooks/useScreenBounds.ts: getComputedStyle(document.documentElement)',
  'features/assistant/hooks/useScreenBounds.ts: window.innerWidth',
  'features/assistant/hooks/useScreenBounds.ts: window.innerHeight',
  // A focused text field tells a keyboard from a shorter screen.
  'features/assistant/hooks/useScreenBounds.ts: document.activeElement',
  // The bubble keeps its own drag pointer.
  'features/assistant/hooks/useBubbleDrag.ts: event.currentTarget.setPointerCapture',
  // Sending closes the on-screen keyboard.
  'features/assistant/hooks/useAssistantMessages.ts: document.activeElement',
]);

function measurements({ path, file, text }: (typeof productionSources)[number]): string[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  // A name the file declares itself (e.g. `const innerHeight = window.innerHeight`) is no global.
  const declared = new Set<string>();
  const collect = (node: ts.Node): void => {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isFunctionDeclaration(node)) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name)
    ) {
      declared.add(node.name.text);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && MEASURING_MEMBERS.has(node.name.text)) {
      found.push(
        `${file}: ${node.expression.getText(source).replaceAll('?', '')}.${node.name.text}`,
      );
    } else if (
      ts.isIdentifier(node) &&
      MEASURING_GLOBALS.has(node.text) &&
      !declared.has(node.text) &&
      !ts.isPropertyAccessExpression(node.parent)
    ) {
      const call = ts.isCallExpression(node.parent) ? node.parent : null;
      found.push(`${file}: ${call === null ? node.text : call.getText(source)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('shared assistant isolation contract', () => {
  it('imports no room UI and no game, by any path form', () => {
    expect(forbiddenImports(productionSources)).toEqual([]);
  });

  it('measures, finds and observes only its own surfaces and the screen', () => {
    const unexpected = productionSources
      .flatMap(measurements)
      .filter((use) => !ALLOWED_MEASUREMENTS.has(use));
    expect(unexpected).toEqual([]);
  });

  it('the import and measurement checks catch what they guard', () => {
    const probe = {
      path: join(WEB_SRC, 'features/assistant/components/Probe.tsx'),
      file: 'features/assistant/components/Probe.tsx',
      text: [
        "import { x } from '../../room/model/zone';",
        "import type { Y } from '@/games/avalon/assistant/avalonAssistant';",
        "const z = import('@game-judge/game-engine/games/werewolf/public');",
        "import { GAME_REGISTRY } from '@game-judge/game-engine/games/registry';",
        'const h = document.querySelector("#zone")?.getBoundingClientRect().height;',
        'new ResizeObserver(() => {});',
      ].join('\n'),
    };
    expect(forbiddenImports([probe])).toEqual([
      `${probe.file} -> ../../room/model/zone`,
      `${probe.file} -> @/games/avalon/assistant/avalonAssistant`,
      `${probe.file} -> @game-judge/game-engine/games/werewolf/public`,
    ]);
    expect(measurements(probe)).toEqual([
      `${probe.file}: document.querySelector("#zone").getBoundingClientRect`,
      `${probe.file}: document.querySelector`,
      `${probe.file}: ResizeObserver`,
    ]);
  });

  it('the avoidance channel and its insets are gone from the repository', () => {
    const removed = [
      ['roomActionZone', 'Reach'].join(''),
      ['BUBBLE_TOP', '_INSET'].join(''),
      ['HOME_INDICATOR', '_INSET'].join(''),
      ['ROOM_HAND', '_REACH'].join(''),
    ];
    // `git grep` over the tracked tree: status 1 is "no match", 0 lists the files that match.
    const search = spawnSync(
      'git',
      [
        'grep',
        '-n',
        '-F',
        ...removed.flatMap((name) => ['-e', name]),
        '--',
        'packages',
        'e2e',
        'contracts',
        'scripts',
        'docs',
      ],
      { cwd: REPO_ROOT, encoding: 'utf-8' },
    );
    if (search.status !== 0 && search.status !== 1) {
      throw new Error(`[FAIL-FAST] git grep failed: ${search.stderr}`);
    }
    const found = search.stdout.split('\n').filter((line) => line !== '');
    expect(found).toEqual([]);
  });

  it('has one bound: the position and the screen with its four safe-area insets', () => {
    expectTypeOf(clampToScreen).parameters.toEqualTypeOf<[BubblePosition, ScreenBounds]>();
    expectTypeOf<keyof ScreenBounds>().toEqualTypeOf<
      'width' | 'height' | 'safeTop' | 'safeRight' | 'safeBottom' | 'safeLeft'
    >();
    expectTypeOf<keyof BubblePosition>().toEqualTypeOf<'x' | 'y'>();
  });
});
