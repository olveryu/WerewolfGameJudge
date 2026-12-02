/**
 * Plays one whole match through the real engine and derives every viewer's task at every
 * state: each screen has exactly one sentence, only the seat whose turn it is gets the work,
 * decoding comes before intercepting, and every waiting sentence names whom it waits for.
 */

import {
  type DecryptoCommand,
  decryptoEngine,
  type DecryptoState,
  type DecryptoTeam,
  getDecryptoSubmissions,
  getDecryptoViewModel,
} from '@game-judge/game-engine/games/decrypto/public';

import {
  buildDecryptoTestLobby,
  driveDecryptoTestCommand,
  prepareDecryptoTestGame,
  startDecryptoTestGame,
} from '@/test-utils/decryptoState';

import { type DecryptoTask, deriveDecryptoTask } from '../decryptoTask';

function asSeat(state: DecryptoState, seat: number, command: DecryptoCommand): DecryptoState {
  const occupant = state.roster[seat];
  if (occupant === null || occupant === undefined) throw new Error(`Missing seat ${seat}`);
  return 'userId' in occupant
    ? driveDecryptoTestCommand(state, command, occupant.userId)
    : driveDecryptoTestCommand(state, command, state.hostUserId, { controlledSeat: seat });
}

function advanceReveal(state: DecryptoState): DecryptoState {
  if (state.phase.kind !== 'playing') throw new Error('Expected reveal');
  const game = state.phase.game;
  if (game.activeTeam === null || game.revealAt === null) throw new Error('Expected reveal timer');
  const decision = decryptoEngine.decide(
    state,
    {
      type: 'decrypto.reveal.advance',
      gameSequence: state.gameSequence,
      round: game.round,
      team: game.activeTeam,
      revealIndex: game.revealIndex,
      revealAt: game.revealAt,
    },
    {
      actor: { kind: 'system', effectId: 'reveal' },
      controlledSeat: null,
      commandId: `reveal-${game.round}-${game.revealIndex}`,
      nowMs: game.revealAt,
      randomSeed: 'reveal',
    },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return decision.events.reduce(decryptoEngine.evolve, state);
}

function wrongCode(code: readonly [number, number, number]): [number, number, number] {
  const unused = [1, 2, 3, 4].find((number) => !code.includes(number));
  if (unused === undefined) throw new Error('A code leaves one number unused');
  return [unused, code[1], code[2]];
}

function game(state: DecryptoState) {
  if (state.phase.kind !== 'playing' && state.phase.kind !== 'ended')
    throw new Error('Expected a match');
  return state.phase.game;
}

function decoderOf(state: DecryptoState, team: DecryptoTeam): number {
  const current = game(state);
  const seat = Object.entries(current.assignments).find(
    ([seat, assigned]) => assigned === team && Number(seat) !== current.encryptors?.[team],
  )?.[0];
  if (seat === undefined) throw new Error(`Missing ${team} decoder`);
  return Number(seat);
}

/** Every state of a two-round match that ends in a tiebreak (both teams miscommunicate twice). */
function playWholeMatch(): readonly DecryptoState[] {
  let state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
  const states: DecryptoState[] = [state];
  const record = (next: DecryptoState) => {
    state = next;
    states.push(state);
  };
  for (const round of [1, 2]) {
    for (const team of ['blue', 'purple'] as const) {
      const encryptor = game(state).encryptors?.[team];
      if (encryptor === undefined) throw new Error('Missing encryptor');
      record(
        asSeat(state, encryptor, { type: 'decrypto.clues.submit', clues: ['甲', '乙', '丙'] }),
      );
    }
    for (const team of ['blue', 'purple'] as const) {
      record(
        asSeat(state, decoderOf(state, team), {
          type: 'decrypto.guess.submit',
          kind: 'decode',
          guess: wrongCode(game(state).codes[team]),
        }),
      );
      if (round > 1)
        record(
          asSeat(state, decoderOf(state, team), {
            type: 'decrypto.guess.submit',
            kind: 'intercept',
            guess: wrongCode(game(state).codes[team === 'blue' ? 'purple' : 'blue']),
          }),
        );
    }
    while (state.phase.kind === 'playing' && game(state).step === 'reveal')
      record(advanceReveal(state));
    if (round === 1)
      record(
        driveDecryptoTestCommand(state, {
          type: 'decrypto.reveal.continue',
          gameSequence: state.gameSequence,
        }),
      );
  }
  for (const team of ['blue', 'purple'] as const)
    record(
      asSeat(state, decoderOf(state, team), {
        type: 'decrypto.tiebreak.submit',
        guesses: ['一', '二', '三', '四'],
      }),
    );
  record(
    driveDecryptoTestCommand(state, {
      type: 'decrypto.tiebreak.judge',
      team: 'blue',
      correct: [true, true, false, false],
    }),
  );
  record(
    driveDecryptoTestCommand(state, {
      type: 'decrypto.tiebreak.judge',
      team: 'purple',
      correct: [true, false, false, false],
    }),
  );
  return states;
}

interface Viewer {
  readonly name: string;
  readonly seat: number | null;
  readonly isHostActing: boolean;
}

const VIEWERS: readonly Viewer[] = [
  { name: 'host at seat 0', seat: 0, isHostActing: true },
  { name: 'player at seat 1', seat: 1, isHostActing: false },
  { name: 'host controlling seat 2', seat: 2, isHostActing: false },
  { name: 'host controlling seat 3', seat: 3, isHostActing: false },
  { name: 'spectator', seat: null, isHostActing: false },
];

function taskFor(state: DecryptoState, viewer: Viewer): DecryptoTask {
  const viewModel = getDecryptoViewModel(state, viewer.seat);
  if (viewModel.game === null) throw new Error('Expected a projected match');
  return deriveDecryptoTask({
    game: viewModel.game,
    submissions: getDecryptoSubmissions(state),
    isEnded: state.phase.kind === 'ended',
    myTeam: viewModel.myTeam,
    seat: viewer.seat,
    isHostActing: viewer.isHostActing,
  });
}

const MATCH = playWholeMatch();
const CELLS = MATCH.flatMap((state, index) =>
  VIEWERS.map((viewer) => ({ state, index, viewer, task: taskFor(state, viewer) })),
);

it('walks the whole match, from the first clue to the settled tiebreak', () => {
  const steps = new Set(MATCH.map((state) => game(state).step));
  expect(steps).toEqual(
    new Set(['encrypt', 'guess', 'reveal', 'continue', 'tiebreakSubmit', 'tiebreakJudge']),
  );
  expect(MATCH.at(-1)?.phase.kind).toBe('ended');
});

it('gives every viewer exactly one sentence at every state', () => {
  for (const { task, viewer, index } of CELLS) {
    expect(task.sentence.trim(), `${index} ${viewer.name}`).not.toBe('');
    expect(task.sentence, `${index} ${viewer.name}`).not.toMatch(/\n/);
  }
});

it('names the seat or team whenever a viewer waits', () => {
  for (const { task, viewer, index } of CELLS) {
    if (task.work.kind !== 'waiting') continue;
    expect(task.waitingFor, `${index} ${viewer.name}`).not.toBeNull();
    expect(task.sentence, `${index} ${viewer.name}`).toMatch(/\d+号|蓝队|紫队|房主|队友|两队/);
  }
});

it('hands each piece of work only to the seat whose turn it is', () => {
  for (const { state, task, viewer, index } of CELLS) {
    const current = game(state);
    const label = `${index} ${viewer.name}: ${task.work.kind}`;
    const team = viewer.seat === null ? null : (current.assignments[viewer.seat] ?? null);
    const submissions = getDecryptoSubmissions(state);
    const isEncryptor = team !== null && current.encryptors?.[team] === viewer.seat;
    switch (task.work.kind) {
      case 'clues':
        expect(current.step, label).toBe('encrypt');
        expect(isEncryptor && task.work.team === team && current.clues[team] === null, label).toBe(
          true,
        );
        break;
      case 'decode':
        expect(current.step, label).toBe('guess');
        expect(team !== null && !isEncryptor && task.work.team === team, label).toBe(true);
        expect(team !== null && submissions?.[team].decode, label).toBe(false);
        break;
      case 'intercept':
        expect(current.round, label).toBeGreaterThan(1);
        expect(team !== null && !isEncryptor && task.work.team !== team, label).toBe(true);
        // The UI enforces decode first, then intercept.
        expect(team !== null && submissions?.[team].decode, label).toBe(true);
        expect(team !== null && submissions?.[team].intercept, label).toBe(false);
        break;
      case 'result':
        expect(task.work.canContinue, label).toBe(viewer.isHostActing);
        break;
      case 'tiebreakSubmit':
        expect(team !== null && task.work.team === team, label).toBe(true);
        expect(team !== null && submissions?.[team].tiebreak, label).toBe(false);
        break;
      case 'tiebreakJudge':
        expect(viewer.isHostActing, label).toBe(true);
        break;
      case 'tiebreakPublic':
        expect(viewer.isHostActing, label).toBe(false);
        break;
      default:
        break;
    }
    if (viewer.seat === null)
      expect(['clues', 'decode', 'intercept', 'tiebreakSubmit'], label).not.toContain(
        task.work.kind,
      );
  }
});

it('marks done steps first, then one current step (none once the round is done)', () => {
  for (const { state, task, viewer, index } of CELLS) {
    if (task.steps === null) continue;
    const label = `${index} ${viewer.name}`;
    const statuses = task.steps.map((step) => step.status).join(',');
    expect(statuses, label).toMatch(/^(done,)*(done|current)(,upcoming)*$/);
    if (state.phase.kind === 'playing' && game(state).step !== 'tiebreakJudge')
      expect(
        task.steps.some((step) => step.label === '拦截'),
        label,
      ).toBe(game(state).round > 1);
  }
});

it('tells the encryptor to stay silent while the team decodes', () => {
  const guessing = CELLS.filter(
    ({ state, viewer }) =>
      game(state).step === 'guess' &&
      viewer.seat !== null &&
      (['blue', 'purple'] as const).some(
        (team) =>
          game(state).encryptors?.[team] === viewer.seat &&
          getDecryptoSubmissions(state)?.[team].decode === false,
      ),
  );
  expect(guessing.length).toBeGreaterThan(0);
  for (const { task } of guessing) expect(task.sentence).toMatch(/不能说话/);
});

it('says who won and how once the match settles', () => {
  const ended = CELLS.filter(({ state }) => state.phase.kind === 'ended');
  for (const { task } of ended) {
    expect(task.work.kind).toBe('ended');
    expect(task.sentence).toBe('蓝队获胜');
    expect(task.hint).toBe('比分持平，加赛蓝队猜对 2 个，紫队 1 个');
    expect(task.steps).toBeNull();
  }
});
