/**
 * Contract: the shared assistant is bounded only by the screen (user ruling 2026-12-02:
 * 「我的小助手，不需要被限制，永远不会被挤开。我想放哪里就哪里。」) and knows no game.
 *
 * ESLint (`no-restricted-imports` for `features/assistant/`) stops the imports first; this test
 * also pins what ESLint does not see: measuring other surfaces, the avoidance channel's return,
 * and the exact shape of the one bound.
 */

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import {
  type BubblePosition,
  clampToScreen,
  type ScreenBounds,
} from '@/features/assistant/model/bubbleLayout';

const WEB_SRC = join(import.meta.dirname, '../../..');
const REPO_ROOT = join(WEB_SRC, '../../..');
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
  .map((file) => ({ file: relative(WEB_SRC, file), text: readFileSync(file, 'utf-8') }));

function violations(pattern: RegExp): string[] {
  return productionSources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
}

describe('shared assistant isolation contract', () => {
  it('reads no room UI', () => {
    expect(violations(/['"]@\/features\/room\//)).toEqual([]);
  });

  it('knows no game: no web game module and no engine game entrypoint', () => {
    const shared = productionSources.filter(({ file }) => file.startsWith('features/assistant/'));
    expect(
      shared
        .filter(({ text }) => /['"](@\/games\/|@game-judge\/game-engine\/games\/)/.test(text))
        .map(({ file }) => file),
    ).toEqual([]);
  });

  it('measures no other surface and subscribes to no reach', () => {
    expect(violations(/\bResizeObserver\b/)).toEqual([]);
    expect(violations(/\bgetBoundingClientRect\b/)).toEqual([]);
    expect(violations(/Reach\b|subscribe\w*Zone/)).toEqual([]);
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
