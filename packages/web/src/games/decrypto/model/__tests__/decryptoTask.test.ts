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

import { type DecryptoTask, deriveDecryptoTask, isDecryptoGuessDone } from '../decryptoTask';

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
  const submissions = getDecryptoSubmissions(state);
  if (viewModel.game === null || viewModel.game.encryptors === null || submissions === null)
    throw new Error('Expected a projected match');
  return deriveDecryptoTask({
    game: viewModel.game,
    submissions,
    encryptors: viewModel.game.encryptors,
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
  for (const { task } of guessing) expect(task.sentence).toBe('这轮别说话、别提示，等队友交答案');
});

it('says who won and how once the match settles, for every way a match ends', () => {
  for (const { state, task } of CELLS.filter(({ state }) => state.phase.kind === 'ended')) {
    expect(task.work.kind).toBe('ended');
    expect(task.steps).toBeNull();
    expect(task.sentence, String(state.gameSequence)).toMatch(/获胜/);
  }
  function result(match: keyof typeof SCRIPTS) {
    const { sentence, work } = endedTask(match);
    if (work.kind !== 'ended') throw new Error(`Expected ${match} to end`);
    return [sentence, work.facts];
  }
  expect(result('tiebreak')).toEqual([
    '蓝队获胜',
    [
      ['判定', '比分持平，进入加赛'],
      ['蓝队', '猜对 2 个'],
      ['紫队', '猜对 1 个'],
    ],
  ]);
  expect(result('interceptions')).toEqual(['蓝队获胜', [['蓝队拦截', '满 2 次']]]);
  expect(result('miscommunications')).toEqual(['紫队获胜', [['蓝队误解', '满 2 次']]]);
  expect(result('directLevelMargin')).toEqual(['紫队获胜', [['蓝队误解', '满 2 次']]]);
  expect(result('pointsDecided')).toEqual([
    '紫队获胜',
    [
      ['蓝队拦截', '满 2 次'],
      ['紫队拦截', '满 2 次'],
      ['判定', '按拦截数减误解数'],
      ['蓝队', '1 分'],
      ['紫队', '2 分'],
    ],
  ]);
  expect(result('eightRounds')).toEqual([
    '平局：双方共同获胜',
    [
      ['判定', '比分持平，进入加赛'],
      ['蓝队', '猜对 2 个'],
      ['紫队', '猜对 2 个'],
    ],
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

const TEAM_NAME: Teams<string> = { blue: '蓝队', purple: '紫队' };

/** The plan's per-screen table (§4.1, rows E1–X1), written out independently of the derivation. */
function expectedCell(
  state: DecryptoState,
  viewer: Viewer,
): Pick<DecryptoTask, 'role' | 'sentence' | 'sub' | 'help'> & { readonly work: string } {
  const current = game(state);
  const submissions = getDecryptoSubmissions(state);
  if (submissions === null || current.encryptors === null) throw new Error('Expected a match');
  const encryptors = current.encryptors;
  const team = viewer.seat === null ? null : (current.assignments[viewer.seat] ?? null);
  const isEncryptor = team !== null && encryptors[team] === viewer.seat;
  const seated = team === null ? null : { label: isEncryptor ? '出题人' : TEAM_NAME[team], team };
  const spectator = { label: '观战', team: null };
  const encryptorName = (of: DecryptoTeam) => `${TEAM_NAME[of]}出题人 ${encryptors[of] + 1} 号`;
  const guessDone = (of: DecryptoTeam) =>
    submissions[of].decode && (current.round === 1 || submissions[of].intercept);
  const none = { sub: null, help: null };
  if (state.phase.kind === 'ended') {
    const ending = taskFor(state, viewer);
    return { role: null, sentence: ending.sentence, sub: ending.sub, help: null, work: 'ended' };
  }
  switch (current.step) {
    case 'encrypt': {
      if (team === null) {
        const pending = (['blue', 'purple'] as const).filter((of) => !submissions[of].clues);
        return {
          role: spectator,
          sentence: `等${pending.map(encryptorName).join('和')}写线索`,
          ...none,
          work: 'waiting',
        };
      }
      if (submissions[team].clues)
        return {
          role: seated,
          sentence: `本队线索已交，等${encryptorName(opponentOf(team))}写线索`,
          ...none,
          work: 'waiting',
        };
      if (isEncryptor)
        return {
          role: seated,
          sentence: '按密码顺序，每个词写一条线索',
          sub: null,
          help: ['每条提示对应密码里一个号码的词。', '提示要让队友想到，又别让对方看出是哪个词。'],
          work: 'clues',
        };
      return {
        role: seated,
        sentence: `等${encryptorName(team)}写线索`,
        sub: null,
        help: ['出题人会按密码顺序给 3 条提示。', '你们再根据提示猜出 3 个号码。'],
        work: 'waiting',
      };
    }
    case 'guess': {
      if (team === null)
        return {
          role: spectator,
          sentence: current.round === 1 ? '两队正在解码' : '两队正在解码和拦截',
          ...none,
          work: 'waiting',
        };
      const opponent = opponentOf(team);
      if (guessDone(team))
        return {
          role: seated,
          sentence: `本队已交齐，等${TEAM_NAME[opponent]}`,
          ...none,
          work: 'waiting',
        };
      if (isEncryptor)
        return {
          role: seated,
          sentence: '这轮别说话、别提示，等队友交答案',
          ...none,
          work: 'waiting',
        };
      if (!submissions[team].decode)
        return {
          role: seated,
          sentence: '猜我方密码',
          sub: '点一格，再按号码',
          help: [
            '每条线索对应我方一个词。',
            '按顺序选出 3 个号码。',
            '全队商量好再交，只能交一次。',
          ],
          work: 'decode',
        };
      return {
        role: { label: `拦截${TEAM_NAME[opponent]}`, team: opponent },
        sentence: `猜${TEAM_NAME[opponent]}的密码`,
        sub: `${TEAM_NAME[opponent]}${guessDone(opponent) ? '已交' : '还没交'}`,
        help: [
          `每一列是${TEAM_NAME[opponent]}这个号码以前的线索。`,
          '3 个号码全猜中，我方记 1 次拦截。',
        ],
        work: 'intercept',
      };
    }
    case 'reveal':
      if (current.activeTeam === null) throw new Error('Expected an active team');
      return {
        role: null,
        sentence: `正在揭晓${TEAM_NAME[current.activeTeam]}`,
        ...none,
        work: 'reveal',
      };
    case 'continue':
      return { role: null, sentence: taskFor(state, viewer).sentence, ...none, work: 'result' };
    case 'tiebreakSubmit': {
      if (team === null)
        return {
          role: spectator,
          sentence: '比分持平，两队正在写加赛答案',
          ...none,
          work: 'waiting',
        };
      const opponent = opponentOf(team);
      if (submissions[team].tiebreak)
        return {
          role: { label: '加赛', team },
          sentence: `本队加赛答案已交，等${TEAM_NAME[opponent]}`,
          ...none,
          work: 'waiting',
        };
      return {
        role: { label: '比分持平 · 加赛', team: opponent },
        sentence: `写出${TEAM_NAME[opponent]}的 4 个词`,
        sub: `${TEAM_NAME[opponent]}${submissions[opponent].tiebreak ? '已交' : '还没交'}`,
        help: null,
        work: 'tiebreakSubmit',
      };
    }
    case 'tiebreakJudge': {
      const pending = current.tiebreakJudgements.blue === null ? 'blue' : 'purple';
      const pair = `${TEAM_NAME[pending]}猜${TEAM_NAME[opponentOf(pending)]}`;
      return viewer.isHost
        ? {
            role: { label: '加赛', team: pending },
            sentence: `点答对的词：${pair}`,
            ...none,
            work: 'tiebreakJudge',
          }
        : {
            role: { label: '加赛', team: null },
            sentence: `房主正在判：${pair}`,
            ...none,
            work: 'tiebreakPublic',
          };
    }
  }
}

it('matches the per-screen table for every viewer at every state', () => {
  for (const { state, task, viewer, index } of CELLS) {
    const expected = expectedCell(state, viewer);
    expect(
      {
        role: task.role,
        sentence: task.sentence,
        sub: task.sub,
        help: task.help,
        work: task.work.kind,
      },
      `${index} ${viewer.name}`,
    ).toEqual(expected);
  }
  // Every row of the table is reached by the scripted matches.
  expect(new Set(CELLS.map(({ task }) => task.work.kind))).toEqual(
    new Set([
      'waiting',
      'clues',
      'decode',
      'intercept',
      'reveal',
      'result',
      'tiebreakSubmit',
      'tiebreakJudge',
      'tiebreakPublic',
      'ended',
    ]),
  );
});

it('keeps each step’s 「?」 text the same in rounds 1, 2 and 3', () => {
  const helps = new Map<string, Set<string>>();
  for (const { state, task } of CELLS.filter(({ index }) => index.startsWith('interceptions'))) {
    if (state.phase.kind !== 'playing' || task.help === null) continue;
    const key = `${task.work.kind}:${task.role?.label ?? ''}`;
    const rounds = helps.get(key) ?? new Set<string>();
    rounds.add(`${game(state).round}:${task.help}`);
    helps.set(key, rounds);
  }
  for (const [key, entries] of helps) {
    const texts = new Set([...entries].map((entry) => entry.slice(entry.indexOf(':') + 1)));
    expect(texts.size, key).toBe(1);
  }
  const decodeRounds = helps.get('decode:蓝队');
  expect(decodeRounds && [...decodeRounds].map((entry) => entry.split(':')[0])).toEqual([
    '1',
    '2',
    '3',
  ]);
});

it('gives a non-host the result’s waiting line naming the next round', () => {
  const continued = CELLS.filter(
    ({ state, viewer }) =>
      state.phase.kind === 'playing' && game(state).step === 'continue' && !viewer.isHost,
  );
  expect(continued.length).toBeGreaterThan(0);
  for (const { state, task, index } of continued)
    expect(task.work, index).toEqual({
      kind: 'result',
      canContinue: false,
      waitingLine: `等房主进入第 ${game(state).round + 1} 轮`,
    });
});

describe('fail-fast derivations', () => {
  function inputFor(state: DecryptoState) {
    const current = game(state);
    const submissions = getDecryptoSubmissions(state);
    if (submissions === null || current.encryptors === null) throw new Error('Expected a match');
    return {
      game: current,
      submissions,
      encryptors: current.encryptors,
      isEnded: state.phase.kind === 'ended',
      myTeam: null,
      seat: null,
      isHost: true,
    };
  }
  const stateAt = (step: string) => {
    const state = MATCHES.tiebreak.find(
      (candidate) => candidate.phase.kind === 'playing' && game(candidate).step === step,
    );
    if (state === undefined) throw new Error(`No ${step} state`);
    return state;
  };

  it('throws on a reveal without an active team', () => {
    const input = inputFor(stateAt('reveal'));
    expect(() =>
      deriveDecryptoTask({ ...input, game: { ...input.game, activeTeam: null } }),
    ).toThrow('[FAIL-FAST] Decrypto reveal without an active team (round 1, step reveal)');
  });

  it('throws on judging with both teams already judged', () => {
    const input = inputFor(stateAt('tiebreakJudge'));
    expect(() =>
      deriveDecryptoTask({
        ...input,
        game: {
          ...input.game,
          tiebreakJudgements: {
            blue: [true, false, false, false],
            purple: [true, false, false, false],
          },
        },
      }),
    ).toThrow('[FAIL-FAST] Decrypto tiebreak judging with both teams judged');
  });

  it('throws on an ended game without an outcome', () => {
    const input = inputFor(MATCHES.tiebreak.at(-1)!);
    expect(() => deriveDecryptoTask({ ...input, game: { ...input.game, outcome: null } })).toThrow(
      '[FAIL-FAST] Decrypto ended without an outcome (round 2)',
    );
  });
});

describe('isDecryptoGuessDone', () => {
  const submitted = (decode: boolean, intercept: boolean) => ({
    blue: { clues: true, decode, intercept, tiebreak: false },
    purple: { clues: true, decode: false, intercept: false, tiebreak: false },
  });
  it('needs only the decode in round 1 and both answers afterwards', () => {
    expect(isDecryptoGuessDone(submitted(true, false), 'blue', 1)).toBe(true);
    expect(isDecryptoGuessDone(submitted(false, false), 'blue', 1)).toBe(false);
    expect(isDecryptoGuessDone(submitted(true, false), 'blue', 2)).toBe(false);
    expect(isDecryptoGuessDone(submitted(false, true), 'blue', 2)).toBe(false);
    expect(isDecryptoGuessDone(submitted(true, true), 'blue', 2)).toBe(true);
  });
});
