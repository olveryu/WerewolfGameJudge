/**
 * Contract test: players are told about card packs, never about the retired tickets.
 *
 * Every finished game now gives one normal card pack (`GAME_NORMAL_PACKS`), the daily target and
 * level-ups give golden packs. The ticket wording (「n 次普通抽奖」「金色抽奖」「抽奖券」, and any
 * 「抽奖」 but the old-draw replay's 「上次的抽奖」) must not come back on any player-facing
 * surface — rules screens, results, toasts, the generator templates that distribute those
 * surfaces — nor in the design docs those surfaces are written from. Copy
 * that states a reward count interpolates it from the engine (`features/gacha/packRewardCopy.ts`).
 *
 * Exempt: the release history (`config/announcements.ts`), which records what each past version
 * shipped, and `docs/archive/`.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

const SCAN_ROOTS = [
  'packages/web/src',
  'packages/game-engine/src',
  'scripts/lib/new-game/templates',
  'docs',
];

const EXEMPT_PATHS = new Set(['packages/web/src/config/announcements.ts']);
const EXEMPT_DIRECTORIES = ['docs/archive'];

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.ts.tmpl', '.tsx.tmpl', '.md', '.md.tmpl'];

const FORBIDDEN_PATTERNS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  {
    pattern: /[0-9一二两三四五六七八九十]+\s*次\s*(普通|金色|黄金)?\s*(抽奖|扭蛋|抽卡)/,
    label: '「n 次…抽奖」 ticket count',
  },
  { pattern: /(普通|金色|黄金)(抽奖|扭蛋)/, label: 'normal/golden ticket draw' },
  { pattern: /次普通/, label: '「次普通」 ticket count' },
  { pattern: /(抽奖|抽卡|扭蛋)(券|机会)/, label: 'draw ticket or chance' },
  // The one draw left is the retired one: the gacha page's replay of an unfinished old draw
  // (「上次的抽奖」) and its docs. Any other 「抽奖」 is the old reward speaking.
  { pattern: /(?<!上次的)抽奖/, label: 'bare 「抽奖」 outside the old-draw replay' },
];

function isTestFile(path: string): boolean {
  return path.includes('/__tests__/') || /\.test\.tsx?$/.test(path);
}

function collectFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = join(directory, entry);
    const path = relative(REPO_ROOT, fullPath);
    if (EXEMPT_DIRECTORIES.some((exempt) => path.startsWith(exempt))) continue;
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (
      SOURCE_EXTENSIONS.some((extension) => entry.endsWith(extension)) &&
      !isTestFile(path) &&
      !EXEMPT_PATHS.has(path)
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('player-facing reward copy speaks in card packs', () => {
  const files = SCAN_ROOTS.flatMap((root) => collectFiles(join(REPO_ROOT, root)));

  it('scans the player-facing surfaces', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it.each(FORBIDDEN_PATTERNS)('no surface uses the $label wording', ({ pattern }) => {
    const hits: string[] = [];
    for (const file of files) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, index) => {
          if (pattern.test(line))
            hits.push(`${relative(REPO_ROOT, file)}:${index + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
