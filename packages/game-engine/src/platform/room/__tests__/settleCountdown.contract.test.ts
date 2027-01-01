import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { decideSettleCountdownArm, SETTLE_COUNTDOWN_MS } from '../settleCountdown';

const gamesDirectory = path.resolve(__dirname, '..', '..', '..', 'games');
const relayTasksPath = path.resolve(__dirname, '..', 'relay', 'tasks.ts');

const engineSourceDirectory = path.resolve(__dirname, '..', '..', '..');

type DeadlineArithmeticDomain =
  | 'skeleton'
  | 'e2StageDeadline'
  | 'relayClock'
  | 'werewolfInlineAutoSkip'
  | 'claimFeedback'
  | 'decryptoReveal';

interface DeadlineArithmeticRegistration {
  /** File relative to `packages/game-engine/src` (posix separators). */
  readonly file: string;
  /** Function enclosing the arithmetic. */
  readonly symbol: string;
  /** Normalized `left + firstRightToken` form of the addition. */
  readonly expression: string;
  readonly domain: DeadlineArithmeticDomain;
}

/**
 * Every now-anchored deadline addition in the game-engine
 * production sources, registered as exact points. The switched
 * points (werewolf wolf-vote and sheriff-vote; avalon vote and
 * quest) contribute no local arithmetic: their call sites pass
 * `nowMs` into the
 * skeleton, and the skeleton's set branch is the one addition.
 */
const EXPECTED_DEADLINE_ARITHMETIC: readonly DeadlineArithmeticRegistration[] = [
  {
    // Server-paced playback uses the effect outbox, not the settlement countdown.
    file: 'games/decrypto/domain/roundCommands.ts',
    symbol: 'beginReveal',
    expression: 'nowMs + DECRYPTO_REVEAL_INTERVAL_MS',
    domain: 'decryptoReveal',
  },
  {
    file: 'games/decrypto/domain/roundCommands.ts',
    symbol: 'advanceReveal',
    expression: 'context.nowMs + DECRYPTO_REVEAL_INTERVAL_MS',
    domain: 'decryptoReveal',
  },
  {
    // Per-seat wrong-answer lock; not a phase deadline or settlement arm.
    file: 'games/spotmatch/engine.ts',
    symbol: 'claimCard',
    expression: 'context.nowMs + SPOTMATCH_WRONG_LOCK_MS',
    domain: 'claimFeedback',
  },
  {
    // Shared successful-claim pause; checked on commands, without a timer effect.
    file: 'games/spotmatch/engine.ts',
    symbol: 'claimCard',
    expression: 'context.nowMs + SPOTMATCH_SUCCESS_PAUSE_MS',
    domain: 'claimFeedback',
  },
  {
    file: 'platform/room/settleCountdown.ts',
    symbol: 'decideSettleCountdownArm',
    expression: 'input.nowMs + SETTLE_COUNTDOWN_MS',
    domain: 'skeleton',
  },
  {
    file: 'games/drawguess/engine.ts',
    symbol: 'dealWords',
    expression: 'context.nowMs + DRAWGUESS_WORD_SELECT_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    file: 'games/drawguess/engine.ts',
    symbol: 'beginDrawing',
    expression: 'phaseStartAt + DRAWGUESS_DRAWING_DURATION_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    file: 'games/drawguess/engine.ts',
    symbol: 'endRound',
    expression: 'context.nowMs + DRAWGUESS_ROUND_END_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    // Guesser speed score is anchored on the full drawing window so
    // the guess-driven deadline compression below never lowers it.
    file: 'games/drawguess/domain/rules.ts',
    symbol: 'computeScoringRemainingMs',
    expression: 'phaseStartAt + DRAWGUESS_DRAWING_DURATION_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    // First correct guess caps the remaining drawing time.
    file: 'games/drawguess/domain/rules.ts',
    symbol: 'computeDeadlineAfterGuess',
    expression: 'nowMs + DRAWGUESS_FIRST_GUESS_REMAINING_CAP_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    // Every non-drawer seat guessed: the round closes shortly after.
    file: 'games/drawguess/domain/rules.ts',
    symbol: 'computeDeadlineAfterGuess',
    expression: 'nowMs + DRAWGUESS_ALL_GUESSED_REMAINING_SECONDS',
    domain: 'e2StageDeadline',
  },
  {
    file: 'platform/room/settleCountdown.ts',
    symbol: 'stageDeadlineAt',
    expression: 'nowMs + seconds',
    domain: 'e2StageDeadline',
  },
  {
    // The scan matches nowMs inside revealEndAt(gallery, nowMs) + duration;
    // the actual anchor is the later of now and the reveal's end.
    file: 'platform/room/relay/gallery.ts',
    symbol: 'controlRelayGallery',
    expression: 'nowMs + duration',
    domain: 'relayClock',
  },
  {
    // The scanner names the preceding function declaration: the actual
    // arithmetic is inside the resolveTransition arrow in the hooks object.
    file: 'games/pictionary/domain/relay.ts',
    symbol: 'controlPictionaryGallery',
    expression: 'nowMs + revealDurationMs',
    domain: 'relayClock',
  },
  {
    file: 'games/storyrelay/domain/relay.ts',
    symbol: 'controlStoryRelayGallery',
    expression: 'nowMs + revealDurationMs',
    domain: 'relayClock',
  },
  {
    file: 'games/werewolf/domain/nightProgression.ts',
    symbol: 'evaluateCurrentStep',
    expression: 'execution.nowMs + randomIntInclusive',
    domain: 'werewolfInlineAutoSkip',
  },
];

/** Concatenated non-test source of one directory tree. */
function readSourceTree(root: string): string {
  const chunks: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(entryPath);
      } else if (entry.name.endsWith('.ts')) {
        chunks.push(fs.readFileSync(entryPath, 'utf8'));
      }
    }
  };
  walk(root);
  return chunks.join('\n');
}

function readGameFile(relativePath: string): string {
  return fs.readFileSync(path.join(gamesDirectory, relativePath), 'utf8');
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Relative paths (posix separators) of every non-test `.ts` file under a tree. */
function listProductionSourceFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(entryPath);
      } else if (entry.name.endsWith('.ts')) {
        files.push(path.relative(root, entryPath).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  return files.sort();
}

/**
 * Blanks out line and block comments (string and template
 * literals are preserved), keeping offsets and newlines intact
 * so positions in the stripped text match the original file.
 */
function stripComments(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const char = source[i]!;
    const next = source[i + 1];
    if (quote !== null) {
      out += char;
      if (char === '\\') {
        out += next ?? '';
        i += 2;
        continue;
      }
      if (char === quote) quote = null;
      i += 1;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      out += char;
      i += 1;
      continue;
    }
    if (char === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (char === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    out += char;
    i += 1;
  }
  return out;
}

interface DeadlineArithmeticHit {
  readonly file: string;
  readonly symbol: string;
  readonly expression: string;
}

/**
 * Finds every now-anchored deadline addition in one production
 * source file: an anchor (`nowMs` / `now` / `phaseStartAt`, bare
 * or behind a dotted prefix, or `Date.now()`) added to a first
 * right-hand token (identifier or numeric literal, optionally
 * parenthesized). The anchor itself may be parenthesized: one
 * closing parenthesis between the anchor and the `+` is part of
 * the matched form. Each hit is pinned to its enclosing
 * function.
 */
function findDeadlineArithmetic(relativeFile: string): DeadlineArithmeticHit[] {
  const source = stripComments(
    fs.readFileSync(path.join(engineSourceDirectory, relativeFile), 'utf8'),
  );
  const pattern =
    /(?<![\w$])(Date\.now\(\))(?=\s*\)?\s*\+)|(?<![\w$])((?:[A-Za-z_$][\w$]*\.)*(?:nowMs|phaseStartAt|now))(?=\s*\)?\s*\+)/g;
  const hits: DeadlineArithmeticHit[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    const left = match[1] ?? match[2]!;
    const rest = source.slice(pattern.lastIndex);
    const right = /^\s*\)?\s*\+\s*\(?\s*([A-Za-z_$][\w$]*|\d[\d_]*)/.exec(rest);
    if (right === null) continue;
    let symbol = '<module>';
    for (const declaration of source
      .slice(0, match.index)
      .matchAll(/function\s+([A-Za-z_$][\w$]*)/g)) {
      symbol = declaration[1]!;
    }
    hits.push({ file: relativeFile, symbol, expression: `${left} + ${right[1]!}` });
  }
  return hits;
}

function byPoint(a: DeadlineArithmeticHit, b: DeadlineArithmeticHit): number {
  return `${a.file}\n${a.symbol}\n${a.expression}`.localeCompare(
    `${b.file}\n${b.symbol}\n${b.expression}`,
  );
}

describe('fixed settlement window', () => {
  it('shortens a timed stage only on completion and never crosses its original cutoff', () => {
    const stage = { armedDeadlineAt: 30000, nowMs: 10000 };
    expect(decideSettleCountdownArm({ ...stage, complete: false })).toEqual({ type: 'noop' });
    expect(decideSettleCountdownArm({ ...stage, complete: true })).toEqual({
      type: 'set',
      deadlineAt: 15000,
    });
    expect(decideSettleCountdownArm({ ...stage, complete: true, nowMs: 28000 })).toEqual({
      type: 'noop',
    });
  });

  it('schedules exactly once, on first completion', () => {
    const first = decideSettleCountdownArm({ complete: true, armedDeadlineAt: null, nowMs: 1000 });
    expect(first).toEqual({ type: 'set', deadlineAt: 6000 });
    expect(SETTLE_COUNTDOWN_MS).toBe(5000);
    for (const complete of [false, true]) {
      for (const nowMs of [1000, 5999, 6000, 6001]) {
        expect(decideSettleCountdownArm({ complete, armedDeadlineAt: 6000, nowMs })).toEqual({
          type: 'noop',
        });
      }
    }
  });

  it('waits indefinitely before everyone has submitted', () => {
    expect(
      decideSettleCountdownArm({ complete: false, armedDeadlineAt: null, nowMs: 86400000 }),
    ).toEqual({ type: 'noop' });
  });
});

describe('settle countdown registry', () => {
  it('registers the shared and direct settlement call sites', () => {
    const hosts = [
      ['platform/steps/progression.ts', ['werewolf:wolf-vote']],
      ['platform/room/relay/tasks.ts', ['pictionary:answer', 'storyrelay:answer']],
      ['games/avalon/engine.ts', ['avalon:vote', 'avalon:quest', 'avalon:result']],
      ['games/secrethitler/domain/gameplay.ts', ['secrethitler:vote', 'secrethitler:result']],
      [
        'games/werewolf/domain/handlers/sheriffElectionHandler.ts',
        ['werewolf:sheriff-vote', 'werewolf:sheriff-result'],
      ],
      ['games/drawbluff/engine.ts', ['drawbluff:drawing', 'drawbluff:writing', 'drawbluff:vote']],
    ] as const;
    const calls = listProductionSourceFiles(engineSourceDirectory).flatMap((file) => {
      const source = stripComments(fs.readFileSync(path.join(engineSourceDirectory, file), 'utf8'));
      const count = countOccurrences(source, 'decideSettleCountdownArm(');
      return count && file !== 'platform/room/settleCountdown.ts' ? [{ file, count }] : [];
    });
    expect(calls).toEqual(
      hosts
        .map(([file, points]) => ({
          file,
          count:
            file.startsWith('platform/') || file.startsWith('games/drawbluff/') ? 1 : points.length,
        }))
        .sort((a, b) => a.file.localeCompare(b.file)),
    );
  });

  it('welds the shared step and relay entry points to their games', () => {
    expect(readGameFile('werewolf/roles/wolfKill.ts')).toContain("kind: 'armCountdown'");
    expect(readGameFile('werewolf/domain/nightProgression.ts')).toContain('evaluateStepProgress(');
    for (const game of ['pictionary', 'storyrelay']) {
      expect(readGameFile(`${game}/domain/relay.ts`)).toContain('decideRelayTask(');
    }
    expect(fs.readFileSync(relayTasksPath, 'utf8')).not.toContain("phaseChanged('settling'");
  });

  it('does not allow local countdown constants', () => {
    const source = readSourceTree(gamesDirectory);
    expect(source).not.toContain('AVALON_SETTLE_COUNTDOWN_SECONDS');
    expect(source).not.toMatch(/const \w*SETTLE_COUNTDOWN\w* =/);
  });

  it('welds the none-manual-close points: werewolf and avalon declare no finish or close command', () => {
    const werewolfCommands = readGameFile('werewolf/commands/types.ts');
    expect(werewolfCommands).not.toContain('finish');
    expect(werewolfCommands).not.toContain('close');
    const avalonCommands = readGameFile('avalon/commands/types.ts');
    expect(avalonCommands).not.toContain('finish');
    expect(avalonCommands).not.toContain('close');
  });

  it('welds werewolf AUTO_SKIP outside the settle countdown', () => {
    const nightProgression = readGameFile('werewolf/domain/nightProgression.ts');
    expect(nightProgression).toContain('randomIntInclusive');
    expect(nightProgression).not.toContain('decideSettleCountdownArm');
  });
});

describe('deadline arithmetic weld (bidirectional)', () => {
  it('registers exact points only: one file, one function, one expression per entry', () => {
    for (const entry of EXPECTED_DEADLINE_ARITHMETIC) {
      expect(entry.file.endsWith('.ts')).toBe(true);
      expect(entry.file).not.toContain('*');
      expect(entry.symbol.length).toBeGreaterThan(0);
      expect(entry.symbol).not.toContain('*');
      expect(entry.expression).toContain(' + ');
    }
  });

  it('confines every now-anchored deadline addition to the registered points', () => {
    const actual = listProductionSourceFiles(engineSourceDirectory)
      .flatMap((file) => findDeadlineArithmetic(file))
      .sort(byPoint);
    const expected = EXPECTED_DEADLINE_ARITHMETIC.map(({ file, symbol, expression }) => ({
      file,
      symbol,
      expression,
    })).sort(byPoint);
    expect(actual).toEqual(expected);
  });

  it('keeps a single source for settlement arithmetic', () => {
    expect(
      EXPECTED_DEADLINE_ARITHMETIC.filter((entry) => entry.domain === 'skeleton'),
    ).toHaveLength(1);
  });
});
