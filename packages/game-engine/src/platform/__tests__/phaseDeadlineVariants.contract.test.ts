/**
 * Phase Deadline variants registry (E-2): the value table below is
 * the one registration of how each game assembles the shared phase
 * expiry guard (`platform/room/phaseDeadline.ts`). The guard's four
 * assembly dimensions are orthogonal — actor channel, revision
 * policy, settle pinning, late-submission policy — and every game's
 * row names its value on each. Changing a game's assembly means
 * updating its row here in the same change.
 *
 * Adoption is registered per game alongside the variant:
 * - 'switched': the engine suite runs the shared scenarios, and
 *   Worker tests exercise the registered handler and transaction guard.
 * - 'outOfDomain': the game has no phase-level deadline domain.
 *   fibking and undercover declare `stageDeadline: false` in the
 *   capabilities table (their phases advance on submissions, not
 *   clocks); the rows here mirror that declaration.
 *
 * Werewolf (switched by the game-client convergence, see
 * `docs/game-client-convergence-design.md` §6.2) settles on the
 * system channel only, like every other stage-deadline game (D3,
 * 2026-11-05 — the public expire command was deleted).
 * Its deadline carriers are the night step's `stepDeadline`
 * and a sheriff voting round's `deadline`; the pin is (game
 * sequence, phase, deadline) where phase is the step id or the
 * voting round — werewolf is night-1 only, so there is no round
 * field. Dispatch is the ordinary inline progression pass, which
 * keeps the audio-ack gate in front of every night transition.
 *
 * The scenario-suite weld follows the capabilities contract's
 * identityViewing weld: a switched game has its protocol contract
 * file; a game without one must not be marked switched.
 *
 * Client trigger registration: no game has a public expire
 * command (D3, 2026-11-05). No client sends expiry — the shared
 * `useStageDeadline` hook is a display-only countdown; the
 * scheduled settle.due delivery is the only channel, and
 * correctness rides on it.
 *
 * Cross-reference to the E-3 registry
 * (`platform/room/__tests__/settleCountdown.contract.test.ts`):
 * the `deadlineAt` the avalon and werewolf rows pin through their
 * settlePin is produced by the E-3 skeleton arm
 * (`decideSettleCountdownArm`), not by an assembly dimension
 * here (werewolf's vacant bottom-card auto-skip arm is the one
 * pinned deadline that the E-3 registry lists as a non-skeleton
 * writer).
 */

import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { GAME_ENGINE_CATALOG, type GameEngineCatalog } from '../../games/catalog';
import type { EffectOf } from '../engine/types';
import { GAME_TYPES, type GameType } from '../protocol/gameTypes';

const gamesDirectory = path.resolve(__dirname, '..', '..', 'games');
const workerGamesDirectory = path.resolve(gamesDirectory, '../../../api-worker/src/games');

/** One parsed program per (directory, helper): building it is the slow part of these welds. */
const programs = new Map<string, { readonly roots: string[]; readonly program: ts.Program }>();

function programOf(directory: string, helper: string) {
  const key = `${directory}\0${helper}`;
  const cached = programs.get(key);
  if (cached !== undefined) return cached;
  const files = fs.globSync('*/**/*.{ts,tsx}', {
    cwd: directory,
    exclude: ['**/__tests__/**', '**/*.test.ts'],
  });
  const roots = files.map((file) => path.join(directory, file));
  const program = ts.createProgram([...roots, helper], {
    noResolve: true,
    noLib: true,
    types: [],
    moduleResolution: ts.ModuleResolutionKind.Node10,
  });
  const built = { roots, program };
  programs.set(key, built);
  return built;
}

/** Resolve the callee, not its spelling: aliases count, imports and shadowed names do not. */
function gamesCalling(directory: string, helper: string, name: string): Set<string> {
  const { roots, program } = programOf(directory, helper);
  const checker = program.getTypeChecker();
  const games = new Set<string>();
  for (const file of roots) {
    const source = program.getSourceFile(file);
    if (!source) throw new Error(`Missing production source ${file}`);
    function calls(node: ts.Node): boolean {
      if (ts.isCallExpression(node)) {
        const declaration = checker.getResolvedSignature(node)?.declaration;
        if (
          declaration &&
          ts.isFunctionDeclaration(declaration) &&
          declaration.name?.text === name &&
          declaration.getSourceFile().fileName === helper
        )
          return true;
      }
      return ts.forEachChild(node, (child) => calls(child) || undefined) === true;
    }
    if (calls(source)) games.add(path.relative(directory, file).split(path.sep)[0]!);
  }
  return games;
}

/**
 * The actor channel of the expiry path. Since D3 (2026-11-05) every
 * stage-deadline game settles on the system channel only — there is
 * no public expire command anywhere — so this dimension has a
 * single value.
 */
type PhaseDeadlineActorChannel = 'systemOnly';

type PhaseDeadlineRevisionPolicy = 'none';

type SettleEffect<G extends GameType> = Extract<
  EffectOf<GameEngineCatalog[G]>,
  { type: `${G}.settle.due` }
>;

/**
 * How a submission arriving at or after the armed deadline is refused, so a round settles on what
 * was in at the deadline (welded below against the game's engine source): 'sharedRelayTask'
 * rejects inside the shared relay task machine; 'gameGuard' calls the shared
 * `rejectIfPastDeadline` gate from the game's own submission commands; 'noSurface' is a game with
 * no submission that races its deadline yet (what `scripts/new-game` scaffolds).
 */
type PhaseDeadlineLateSubmission = 'sharedRelayTask' | 'gameGuard' | 'noSurface';

interface PhaseDeadlineVariant<G extends GameType> {
  readonly actorChannel: PhaseDeadlineActorChannel;
  readonly revisionPolicy: PhaseDeadlineRevisionPolicy;
  readonly settlePin: Record<keyof SettleEffect<G>['payload'], true>;
  readonly lateSubmission: PhaseDeadlineLateSubmission;
}

type PhaseDeadlineRow<G extends GameType> = [SettleEffect<G>] extends [never]
  ? {
      readonly adoption: 'outOfDomain';
      /** Why this game has no phase-deadline row: see the file header. */
      readonly domain: 'noStageDeadline';
    }
  : {
      readonly adoption: 'switched';
      readonly variant: PhaseDeadlineVariant<G>;
    };

/** Registered phase-deadline assembly per game. */
const EXPECTED_PHASE_DEADLINE_VARIANTS: { readonly [G in GameType]: PhaseDeadlineRow<G> } = {
  werewolf: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { gameSequence: true, phase: true, deadlineAt: true },
      // Wolf votes (night step submissions) and sheriff ballots each check their own carrier.
      lateSubmission: 'gameGuard',
    },
  },
  fibking: { adoption: 'outOfDomain', domain: 'noStageDeadline' },
  pictionary: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { roundId: true, phaseRevision: true, stepIndex: true, deadlineAt: true },
      // A ready change (「继续编辑」) at or after the armed settle countdown and a late entry both
      // reject inside the shared relay task machine.
      lateSubmission: 'sharedRelayTask',
    },
  },
  undercover: { adoption: 'outOfDomain', domain: 'noStageDeadline' },
  storyrelay: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { roundId: true, phaseRevision: true, stepIndex: true, deadlineAt: true },
      lateSubmission: 'sharedRelayTask',
    },
  },
  drawguess: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { gameSequence: true, phaseRevision: true, turnIndex: true, deadlineAt: true },
      lateSubmission: 'gameGuard',
    },
  },
  avalon: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { gameSequence: true, phase: true, round: true, deadlineAt: true },
      // Team ballots and quest plays.
      lateSubmission: 'gameGuard',
    },
  },
  spotmatch: { adoption: 'outOfDomain', domain: 'noStageDeadline' },
  secrethitler: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { gameSequence: true, phase: true, round: true, deadlineAt: true },
      lateSubmission: 'gameGuard',
    },
  },
  decrypto: { adoption: 'outOfDomain', domain: 'noStageDeadline' },
  toolbox: { adoption: 'outOfDomain', domain: 'noStageDeadline' },
  drawbluff: {
    adoption: 'switched',
    variant: {
      actorChannel: 'systemOnly',
      revisionPolicy: 'none',
      settlePin: { gameSequence: true, round: true, deadlineAt: true },
      // Drawing, writing and voting each settle on one countdown (told apart by its deadline).
      // Marks and votes stay changeable during it; one at or after the deadline rejects.
      lateSubmission: 'gameGuard',
    },
  },
};

describe('phase deadline variants registry', () => {
  it('requires exactly the registered games to call the Engine guard and Worker factory', () => {
    const timed = new Set(
      GAME_TYPES.filter((game) => EXPECTED_PHASE_DEADLINE_VARIANTS[game].adoption === 'switched'),
    );
    expect(
      gamesCalling(
        gamesDirectory,
        path.resolve(gamesDirectory, '../platform/room/phaseDeadline.ts'),
        'guardPhaseExpiry',
      ),
    ).toEqual(timed);
    expect(
      gamesCalling(
        workerGamesDirectory,
        path.resolve(workerGamesDirectory, '../platform/gameModules/settleDue.ts'),
        'createSettleDueHandler',
      ),
    ).toEqual(timed);
  });
  it('registers every game exactly once', () => {
    expect(Object.keys(EXPECTED_PHASE_DEADLINE_VARIANTS).sort()).toEqual([...GAME_TYPES].sort());
  });

  it('requires a typed settle effect exactly for stageDeadline engines', () => {
    for (const gameType of GAME_TYPES) {
      const row = EXPECTED_PHASE_DEADLINE_VARIANTS[gameType];
      expect(GAME_ENGINE_CATALOG[gameType].capabilities.stageDeadline, gameType).toBe(
        row.adoption === 'switched',
      );
    }
  });

  it('welds the shared scenario suite to exactly the switched games', () => {
    for (const gameType of GAME_TYPES) {
      const row = EXPECTED_PHASE_DEADLINE_VARIANTS[gameType];
      const suiteExists = fs.existsSync(
        path.join(gamesDirectory, gameType, '__tests__', 'phaseDeadlineProtocol.contract.test.ts'),
      );
      expect(suiteExists).toBe(row.adoption === 'switched');
    }
  });

  it('welds the late-submission registration to the shared gate call in each game engine', () => {
    const gated = new Set(
      GAME_TYPES.filter((game) => {
        const row = EXPECTED_PHASE_DEADLINE_VARIANTS[game];
        return row.adoption === 'switched' && row.variant.lateSubmission === 'gameGuard';
      }),
    );
    expect(
      gamesCalling(
        gamesDirectory,
        path.resolve(gamesDirectory, '../platform/room/phaseDeadline.ts'),
        'rejectIfPastDeadline',
      ),
    ).toEqual(gated);
  });
});
