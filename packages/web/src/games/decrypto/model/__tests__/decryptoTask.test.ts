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
  getDecryptoEnding,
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

type Teams<T> = Readonly<Record<DecryptoTeam, T>>;

/** One round: whether each team decodes its own code, and whether it intercepts the other's. */
interface RoundScript {
  readonly decodes: Teams<boolean>;
  readonly intercepts: Teams<boolean>;
}

interface MatchScript {
  readonly name: string;
  readonly rounds: readonly RoundScript[];
  /** The host's tiebreak judgements, when the script ends level. */
  readonly judgements?: Teams<readonly [boolean, boolean, boolean, boolean]>;
}

const opponentOf = (team: DecryptoTeam): DecryptoTeam => (team === 'blue' ? 'purple' : 'blue');

/** Every state of one scripted match, played through the real engine until it ends. */
function playMatch(script: MatchScript): readonly DecryptoState[] {
  let state = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
  const states: DecryptoState[] = [state];
  const record = (next: DecryptoState) => {
    state = next;
    states.push(state);
  };
  for (const [index, round] of script.rounds.entries()) {
    if (state.phase.kind !== 'playing')
      throw new Error(`${script.name}: ended before ${index + 1}`);
    for (const team of ['blue', 'purple'] as const) {
      const encryptor = game(state).encryptors?.[team];
      if (encryptor === undefined) throw new Error('Missing encryptor');
      record(
        asSeat(state, encryptor, {
          type: 'decrypto.clues.submit',
          gameSequence: state.gameSequence,
          round: game(state).round,
          clues: ['甲', '乙', '丙'],
        }),
      );
    }
    for (const team of ['blue', 'purple'] as const) {
      const own = game(state).codes[team];
      record(
        asSeat(state, decoderOf(state, team), {
          type: 'decrypto.guess.submit',
          kind: 'decode',
          gameSequence: state.gameSequence,
          round: game(state).round,
          guess: round.decodes[team] ? [own[0], own[1], own[2]] : wrongCode(own),
        }),
      );
      if (game(state).round > 1) {
        const theirs = game(state).codes[opponentOf(team)];
        record(
          asSeat(state, decoderOf(state, team), {
            type: 'decrypto.guess.submit',
            kind: 'intercept',
            gameSequence: state.gameSequence,
            round: game(state).round,
            guess: round.intercepts[team] ? [theirs[0], theirs[1], theirs[2]] : wrongCode(theirs),
          }),
        );
      }
    }
    while (state.phase.kind === 'playing' && game(state).step === 'reveal')
      record(advanceReveal(state));
    if (state.phase.kind === 'playing' && game(state).step === 'continue')
      record(
        driveDecryptoTestCommand(state, {
          type: 'decrypto.reveal.continue',
          gameSequence: state.gameSequence,
        }),
      );
  }
  if (state.phase.kind === 'playing' && game(state).step === 'tiebreakSubmit') {
    const judgements = script.judgements;
    if (judgements === undefined) throw new Error(`${script.name}: unexpected tiebreak`);
    for (const team of ['blue', 'purple'] as const)
      record(
        asSeat(state, decoderOf(state, team), {
          type: 'decrypto.tiebreak.submit',
          gameSequence: state.gameSequence,
          guesses: ['一', '二', '三', '四'],
        }),
      );
    for (const team of ['blue', 'purple'] as const)
      record(
        driveDecryptoTestCommand(state, {
          type: 'decrypto.tiebreak.judge',
          team,
          correct: [...judgements[team]],
        }),
      );
  }
  if (state.phase.kind !== 'ended') throw new Error(`${script.name}: did not end`);
  return states;
}

const both = (value: boolean): Teams<boolean> => ({ blue: value, purple: value });
const quietRound: RoundScript = { decodes: both(true), intercepts: both(false) };

const SCRIPTS = {
  /** Both teams miscommunicate twice; the tiebreak goes to blue 2:1. */
  tiebreak: {
    name: 'tiebreak',
    rounds: [
      { decodes: both(false), intercepts: both(false) },
      { decodes: both(false), intercepts: both(false) },
    ],
    judgements: { blue: [true, true, false, false], purple: [true, false, false, false] },
  },
  /** Blue intercepts purple in rounds 2 and 3 and wins on two interceptions. */
  interceptions: {
    name: 'interceptions',
    rounds: [
      quietRound,
      { decodes: both(true), intercepts: { blue: true, purple: false } },
      { decodes: both(true), intercepts: { blue: true, purple: false } },
    ],
  },
  /** Blue miscommunicates twice; the margin goes to purple. */
  miscommunications: {
    name: 'miscommunications',
    rounds: [
      { decodes: { blue: false, purple: true }, intercepts: both(false) },
      { decodes: { blue: false, purple: true }, intercepts: both(false) },
    ],
  },
  /** Blue's second miscommunication alone ends it for purple although the margins are level. */
  directLevelMargin: {
    name: 'directLevelMargin',
    rounds: [
      { decodes: { blue: false, purple: true }, intercepts: both(false) },
      { decodes: both(false), intercepts: { blue: true, purple: false } },
    ],
  },
  /** Both teams reach a second interception in round 3, so points decide for purple. */
  pointsDecided: {
    name: 'pointsDecided',
    rounds: [
      { decodes: { blue: false, purple: true }, intercepts: both(false) },
      { decodes: both(true), intercepts: both(true) },
      { decodes: both(true), intercepts: both(true) },
    ],
  },
  /** Eight quiet rounds end level, and an even tiebreak is a shared win. */
  eightRounds: {
    name: 'eightRounds',
    rounds: Array.from({ length: 8 }, () => quietRound),
    judgements: { blue: [true, true, false, false], purple: [false, true, true, false] },
  },
} satisfies Record<string, MatchScript>;

const MATCHES = Object.fromEntries(
  Object.entries(SCRIPTS).map(([key, script]) => [key, playMatch(script)]),
) as Record<keyof typeof SCRIPTS, readonly DecryptoState[]>;

interface Viewer {
  readonly name: string;
  readonly seat: number | null;
  readonly isHost: boolean;
}

const VIEWERS: readonly Viewer[] = [
  { name: 'host at seat 0', seat: 0, isHost: true },
  { name: 'player at seat 1', seat: 1, isHost: false },
  { name: 'host controlling seat 2', seat: 2, isHost: true },
  { name: 'host controlling seat 3', seat: 3, isHost: true },
  { name: 'spectator', seat: null, isHost: false },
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
    isHost: viewer.isHost,
  });
}

const CELLS = Object.entries(MATCHES).flatMap(([match, states]) =>
  states.flatMap((state, step) =>
    VIEWERS.map((viewer) => ({
      state,
      index: `${match}#${step}`,
      viewer,
      task: taskFor(state, viewer),
    })),
  ),
);

function endedTask(match: keyof typeof SCRIPTS): DecryptoTask {
  const last = MATCHES[match].at(-1);
  if (last === undefined) throw new Error('Empty match');
  return taskFor(last, VIEWERS[1]!);
}

/** The result-screen sentence of one round, as the host sees it once the reveal is done. */
function resultSentence(match: keyof typeof SCRIPTS, round: number): string {
  const state = MATCHES[match].find(
    (candidate) =>
      candidate.phase.kind === 'playing' &&
      game(candidate).round === round &&
      game(candidate).step === 'continue',
  );
  if (state === undefined) throw new Error(`${match}: no completed round ${round}`);
  return taskFor(state, VIEWERS[0]!).sentence;
}

it('walks every step of a match, from the first clue to the settled tiebreak', () => {
  const steps = new Set(MATCHES.tiebreak.map((state) => game(state).step));
  expect(steps).toEqual(
    new Set(['encrypt', 'guess', 'reveal', 'continue', 'tiebreakSubmit', 'tiebreakJudge']),
  );
  for (const states of Object.values(MATCHES)) expect(states.at(-1)?.phase.kind).toBe('ended');
  expect(game(MATCHES.eightRounds.at(-1)!).round).toBe(8);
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
        expect(task.work.canContinue, label).toBe(viewer.isHost);
        break;
      case 'tiebreakSubmit':
        expect(team !== null && task.work.team === team, label).toBe(true);
        expect(team !== null && submissions?.[team].tiebreak, label).toBe(false);
        break;
      case 'tiebreakJudge':
        expect(viewer.isHost, label).toBe(true);
        break;
      case 'tiebreakPublic':
        expect(viewer.isHost, label).toBe(false);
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

it('says who won and how once the match settles, for every way a match ends', () => {
  for (const { state, task } of CELLS.filter(({ state }) => state.phase.kind === 'ended')) {
    expect(task.work.kind).toBe('ended');
    expect(task.steps).toBeNull();
    expect(task.sentence, String(state.gameSequence)).toMatch(/获胜/);
  }
  expect([endedTask('tiebreak').sentence, endedTask('tiebreak').hint]).toEqual([
    '蓝队获胜',
    '比分持平，加赛蓝队猜对 2 个，紫队 1 个',
  ]);
  expect([endedTask('interceptions').sentence, endedTask('interceptions').hint]).toEqual([
    '蓝队获胜',
    '蓝队拦截满 2 次',
  ]);
  expect([endedTask('miscommunications').sentence, endedTask('miscommunications').hint]).toEqual([
    '紫队获胜',
    '蓝队误解满 2 次',
  ]);
  expect([endedTask('directLevelMargin').sentence, endedTask('directLevelMargin').hint]).toEqual([
    '紫队获胜',
    '蓝队误解满 2 次',
  ]);
  expect([endedTask('pointsDecided').sentence, endedTask('pointsDecided').hint]).toEqual([
    '紫队获胜',
    '蓝队拦截满 2 次，紫队拦截满 2 次；按拦截数减误解数：蓝队 1，紫队 2',
  ]);
  expect([endedTask('eightRounds').sentence, endedTask('eightRounds').hint]).toEqual([
    '平局：双方共同获胜',
    '比分持平，加赛两队都猜对 2 个',
  ]);
});

it('explains every ending with the same judgement the engine used to decide it', () => {
  for (const [match, states] of Object.entries(MATCHES)) {
    const final = states.at(-1);
    if (final === undefined || final.phase.kind !== 'ended') throw new Error(`${match}: not ended`);
    const ended = final.phase.game;
    const ending = getDecryptoEnding(ended);
    const wentToTiebreak = ended.tiebreakJudgements.blue !== null;
    expect(ending?.reachedEnd, match).toBe(true);
    // A tiebreak only follows a level points decision; otherwise the copy's judgement is the result.
    expect(ending?.outcome ?? null, match).toBe(wentToTiebreak ? null : ended.outcome);
    if (wentToTiebreak) expect(ending?.byPoints, match).toBe(true);
  }
});

it('sums up what each round scored', () => {
  expect(resultSentence('tiebreak', 1)).toBe('两队都没解对，各记 1 次误解');
  expect(resultSentence('interceptions', 1)).toBe('两队都解对了，没有记分');
  expect(resultSentence('interceptions', 2)).toBe('蓝队拦截成功 +1');
  expect(resultSentence('miscommunications', 1)).toBe('蓝队没解对，记 1 次误解');
  expect(resultSentence('eightRounds', 2)).toBe('两队都解对，也都没被拦截，没有记分');
});

it('tells a finished team that it waits for the other team, which has not submitted yet', () => {
  const teamOf = (state: DecryptoState, seat: number | null) =>
    seat === null ? undefined : game(state).assignments[seat];
  const finished = CELLS.filter(({ state, viewer }) => {
    const submissions = getDecryptoSubmissions(state);
    const team = teamOf(state, viewer.seat);
    if (game(state).step !== 'guess' || submissions === null || team === undefined) return false;
    const own = submissions[team];
    return (
      own.decode &&
      (game(state).round === 1 || own.intercept) &&
      !submissions[opponentOf(team)].decode
    );
  });
  expect(finished.length).toBeGreaterThan(0);
  for (const { state, task, viewer, index } of finished) {
    const opponent = opponentOf(teamOf(state, viewer.seat)!) === 'blue' ? '蓝队' : '紫队';
    expect(task.sentence, `${index} ${viewer.name}`).toBe(`本队已交齐，等${opponent}`);
    expect(task.waitingFor, `${index} ${viewer.name}`).toBe(opponent);
  }
});
