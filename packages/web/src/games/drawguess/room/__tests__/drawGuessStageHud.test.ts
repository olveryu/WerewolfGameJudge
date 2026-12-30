/**
 * createDrawGuessStageHud: the information bar for word select, drawing and round end, built
 * from real engine states; lobby and the final ranking are not stage content.
 */
import {
  DEFAULT_DRAWGUESS_CONFIG,
  DRAWGUESS_DRAWING_DURATION_SECONDS,
  DRAWGUESS_ROUND_END_SECONDS,
  DRAWGUESS_WORD_SELECT_SECONDS,
  type DrawGuessCommand,
  drawGuessEngine,
  type DrawGuessState,
  getDrawGuessViewModel,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';

import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import { createDrawGuessStageHud, type DrawGuessStageHudInput } from '../drawGuessStageHud';

type CommandContext = Parameters<typeof drawGuessEngine.decide>[2];

const NOW_MS = 1000;

/**
 * A four-seat game: the host sits at `hostSeat` and bots fill the rest. The drawer queue runs in
 * seat order, so seat 0 draws first.
 */
function playTo(
  hostSeat: number,
  target: 'lobby' | 'dealing' | 'wordSelect' | 'drawing' | 'roundEnd',
) {
  let commandNumber = 0;
  let nowMs = NOW_MS;
  let state: DrawGuessState = drawGuessEngine.createInitialState(
    { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 4 },
    { roomCode: '1234', hostUserId: 'host', nowMs, commandId: 'create' },
  );
  const apply = (command: DrawGuessCommand, context: CommandContext) => {
    const decision = drawGuessEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(drawGuessEngine.evolve, state);
  };
  const execution = () => {
    commandNumber += 1;
    return { nowMs, commandId: `command:${commandNumber}`, randomSeed: `seed:${commandNumber}` };
  };
  const asHost = (command: DrawGuessCommand, controlledSeat: number | null = null) =>
    apply(command, { actor: { kind: 'user', userId: 'host' }, controlledSeat, ...execution() });
  const asSystem = (command: DrawGuessCommand) =>
    apply(command, {
      actor: { kind: 'system', effectId: 'effect:test' },
      controlledSeat: null,
      ...execution(),
    });

  asHost({ type: 'room.seat.take', seat: hostSeat, profile: { displayName: '房主' } });
  asHost({ type: 'room.seat.fillBots' });
  if (target === 'lobby') return state;
  asHost({ type: 'drawguess.game.begin' });
  if (target === 'dealing') return state;
  asSystem({
    type: 'drawguess.words.dealt',
    gameSequence: state.gameSequence,
    turnIndex: 0,
    choices: [
      { word: '大熊猫', pinyinInitials: 'd x m' },
      { word: '火锅', pinyinInitials: 'h g' },
      { word: '风筝', pinyinInitials: 'f z' },
    ],
  });
  if (target === 'wordSelect') return state;
  asHost(
    {
      type: 'drawguess.word.choose',
      word: '大熊猫',
      phaseRevision: state.phaseRevision,
      turnIndex: state.turnIndex,
    },
    hostSeat === 0 ? null : 0,
  );
  if (target === 'drawing') return state;
  if (state.phase.kind !== 'drawing') throw new Error('expected drawing');
  nowMs = state.phase.deadlineAt;
  asSystem({ type: 'drawguess.phase.settleExpired' });
  return state;
}

/** Seat 1 has guessed (success badge); the others carry no badge. */
const SEATS = seatSource([
  seatViewModel(0),
  seatViewModel(1, { statusBadge: { label: '已猜中', tone: 'success' } }),
  seatViewModel(2, { isBot: true }),
  seatViewModel(3, { isBot: true }),
]);

function hudInput(
  state: DrawGuessState,
  {
    effectiveSeat = 0,
    ...overrides
  }: Partial<DrawGuessStageHudInput> & { effectiveSeat?: number | null } = {},
): DrawGuessStageHudInput {
  return {
    state: projectDrawGuessStateForUser(state, state.hostUserId),
    viewModel: getDrawGuessViewModel(state, effectiveSeat),
    remainingSeconds: 42,
    seats: SEATS,
    ...overrides,
  };
}

describe('createDrawGuessStageHud', () => {
  it('returns null outside the in-play phases', () => {
    expect(createDrawGuessStageHud(hudInput(playTo(0, 'lobby')))).toBeNull();
  });

  it('throws when a phase with a deadline has no remaining seconds', () => {
    expect(() =>
      createDrawGuessStageHud(hudInput(playTo(0, 'drawing'), { remainingSeconds: null })),
    ).toThrow('DrawGuess drawing stage has no remaining seconds');
  });

  it('shows no countdown while the server deals the word choices', () => {
    const hud = createDrawGuessStageHud(
      hudInput(playTo(1, 'dealing'), { effectiveSeat: 1, remainingSeconds: null }),
    );
    expect(hud?.timer).toBeNull();
    expect(hud?.chips[1]).toEqual({
      key: 'activity',
      label: '选词',
      detail: null,
      tone: 'accent',
    });
  });

  it('shows the turn, a plain roster and the word select countdown', () => {
    const hud = createDrawGuessStageHud(hudInput(playTo(0, 'wordSelect')));
    expect(hud).toEqual({
      chips: [
        { key: 'turn', label: '第 1/8 轮', detail: null, tone: 'neutral' },
        { key: 'activity', label: '选词', detail: null, tone: 'accent' },
      ],
      roster: {
        chipLabel: '名单',
        title: '本轮玩家',
        sections: {
          kind: 'progress',
          groupTitles: { acting: '画手', pending: '等待', done: '已猜中' },
          actingSeat: 0,
        },
        pendingLabel: '等待',
      },
      timer: { label: '选词', remainingSeconds: 42, totalSeconds: DRAWGUESS_WORD_SELECT_SECONDS },
      secondaryChips: [],
    });
  });

  it('shows the word and guessed count without duplicating scores from the ranking', () => {
    const hud = createDrawGuessStageHud(hudInput(playTo(0, 'drawing')));
    expect(hud?.chips).toEqual([
      { key: 'turn', label: '第 1/8 轮', detail: null, tone: 'neutral' },
      { key: 'word', label: '大熊猫', detail: '3 字', tone: 'accent' },
    ]);
    expect(hud?.secondaryChips).toEqual([]);
    expect(hud?.roster?.chipLabel).toBe('已猜中 1/3');
    expect(hud?.roster?.sections).toMatchObject({
      kind: 'progress',
      groupTitles: { pending: '还在猜' },
    });
    expect(hud?.timer).toEqual({
      label: '作画',
      remainingSeconds: 42,
      totalSeconds: DRAWGUESS_DRAWING_DURATION_SECONDS,
    });
  });

  it('shows the pinyin-initial hint to a guesser', () => {
    const hud = createDrawGuessStageHud(hudInput(playTo(0, 'drawing'), { effectiveSeat: 2 }));
    expect(hud?.chips[1]).toEqual({ key: 'word', label: '_ _ _', detail: '3 字', tone: 'accent' });
  });

  it('omits the score chip for a spectator', () => {
    const hud = createDrawGuessStageHud(hudInput(playTo(0, 'drawing'), { effectiveSeat: null }));
    expect(hud?.chips.map((chip) => chip.key)).toEqual(['turn', 'word']);
    expect(hud?.secondaryChips).toEqual([]);
  });

  it('shows the artist alongside the turn and round end countdown after the drawing', () => {
    const input = hudInput(playTo(0, 'roundEnd'));
    const hud = createDrawGuessStageHud(input);
    expect(hud).toEqual({
      chips: [
        { key: 'turn', label: '第 1/8 轮', detail: null, tone: 'neutral' },
        expect.objectContaining({
          key: 'artist',
          label: `${input.seats.getSeat(0).player?.displayName} 作画`,
        }),
      ],
      roster: null,
      timer: { label: '结算', remainingSeconds: 42, totalSeconds: DRAWGUESS_ROUND_END_SECONDS },
      secondaryChips: [],
    });
  });

  it('counts down for a bot drawer without changing the roster near the deadline', () => {
    const input = hudInput(playTo(3, 'drawing'), { effectiveSeat: 3 });
    const initial = createDrawGuessStageHud(input);
    const ending = createDrawGuessStageHud({ ...input, remainingSeconds: 5 });
    expect(ending?.timer?.remainingSeconds).toBe(5);
    expect(ending?.roster).toEqual(initial?.roster);
  });
});
