/**
 * The running game on the real room page: what each viewer sees, which presses reach the room and
 * which stay on the device. The engine and its per-viewer projection are the real ones.
 */
import {
  type ForeheadState,
  getForeheadCard,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ZONE_CONFIRM_ARM_DELAY_MS } from '@/features/room/components/RoomActionZone';
import { FOREHEAD_PENALTY_ART, getForeheadCardArt } from '@/games/forehead/model/cardArt';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  getForeheadTestAnswer,
  getForeheadTestMiss,
  passForeheadTurnTo,
  playForeheadTestMove,
  removeForeheadTestSeat,
  setForeheadTestMarks,
  startForeheadTestGame,
  viewForeheadAs,
} from '@/test-utils/foreheadState';
import { undeliveredRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { type RenderedForeheadRoom, renderForeheadRoom } from './renderForeheadRoom';

vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentAvatarTile: () => null,
  ResidentSceneLayer: () => null,
}));

/** Four humans; seat 0 (the host) acts, and its turn has just opened. */
const humanTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), seat);
/** The same table once seat 0 has said it did not ask: it may guess now. */
const guessTable = () => answerForeheadTestAsk(humanTable(), false);
/** The host, `u1` and two test seats; `seat` acts. */
const botTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby(), seat);

const answerOf = getForeheadTestAnswer;
const missOf = getForeheadTestMiss;
const wordOf = (cardId: string) => getForeheadCard(cardId).name;

const card = (cardId: string) => screen.getByTestId(TESTIDS.foreheadCard(cardId));
const grid = () => screen.getByRole('group', { name: '候选牌' });
const key = (testId: string) => screen.getByTestId(testId);
const player = (seat: number) => screen.getByTestId(TESTIDS.foreheadPlayer(seat));

/** The labels of the footer's keys, left to right, read from the row `testId` stands in. */
function keysBeside(testId: string): (string | null)[] {
  const row = key(testId).parentElement;
  if (row === null) throw new Error('expected a row of keys');
  return within(row)
    .getAllByRole('button')
    .map((button) => button.textContent);
}

/** The pictures inside `element`, apart from the mark of its 🍅 count. */
const picturesIn = (element: HTMLElement) =>
  [...element.querySelectorAll('img')]
    .map((picture) => picture.getAttribute('src'))
    .filter((url) => url !== FOREHEAD_PENALTY_ART);

/** The cards a human seat still guesses from, in the order they stand on its screen. */
function candidatesOf(state: ForeheadState, seat = 0): readonly string[] {
  const { phase } = viewForeheadAs(state, seat === 0 ? 'host' : `u${seat}`);
  if (phase.kind !== 'playing' || phase.self.kind !== 'active') {
    throw new Error(`Seat ${seat} is not guessing`);
  }
  return phase.self.candidateIds;
}

/** Two of seat 0's cards, neither of them its own, in panel order. */
function twoMisses(state: ForeheadState): readonly [string, string] {
  const [first, second] = candidatesOf(state).filter((cardId) => cardId !== answerOf(state, 0));
  if (first === undefined || second === undefined) throw new Error('Seat 0 has too few cards');
  return [first, second];
}

function turnOf(state: ForeheadState) {
  if (state.phase.kind !== 'playing') throw new Error('expected a running game');
  const { turnSequence, order, cursor } = state.phase.match;
  const seat = order[cursor];
  if (seat === undefined) throw new Error('expected an acting seat');
  return { gameSequence: state.gameSequence, turnSequence, seat };
}

/** Waits until the step that just opened can be answered. */
const settleStep = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ZONE_CONFIRM_ARM_DELAY_MS + 50);
      }),
  );

/** Runs `play` on a clock that moves only when told to, however slow the machine is. */
async function onHeldClock(play: (advance: (ms: number) => Promise<unknown>) => Promise<void>) {
  vi.useFakeTimers();
  try {
    await play((ms) => act(() => vi.advanceTimersByTimeAsync(ms)));
  } finally {
    // Work left on a clock that stops would never run, not even for the tests that follow.
    await act(() => vi.runOnlyPendingTimersAsync());
    vi.useRealTimers();
  }
}

/** Puts the app in the background, as switching to another one does. */
function leaveApp() {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  visibility.mockRestore();
}

async function openTable(state: ForeheadState, viewer = 'host'): Promise<RenderedForeheadRoom> {
  const room = renderForeheadRoom(state, viewer);
  await screen.findByTestId(TESTIDS.foreheadStage);
  return room;
}

/** Opens a table whose acting seat is the viewer's, past the moment in which no key answers. */
async function openSettledTable(state: ForeheadState): Promise<RenderedForeheadRoom> {
  const room = await openTable(state);
  await settleStep();
  return room;
}

async function openIdentities(user: ReturnType<typeof userEvent.setup>) {
  await user.click(key(TESTIDS.foreheadShowIdentities));
  return screen.findByRole('dialog', { name: '所有人的身份' });
}

/**
 * Closes the announcement of a solved card. It takes no press until it has been up long enough to
 * be read, so the way out is tried again until it works.
 */
async function closeAnnouncement(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByTestId(TESTIDS.foreheadSolvedDialog);
  await waitFor(
    async () => {
      await user.keyboard('{Escape}');
      expect(screen.queryByTestId(TESTIDS.foreheadSolvedDialog)).not.toBeInTheDocument();
    },
    { timeout: 3000 },
  );
}

/** The host acts for a test seat, taken over from the roster. */
async function takeOver(user: ReturnType<typeof userEvent.setup>, seat: number) {
  await user.click(await screen.findByRole('button', { name: /名单 4/ }));
  const roster = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
  const row = within(roster)
    .getByText(`机器人${seat + 1}号`)
    .closest('li');
  if (row === null) throw new Error(`no roster row for seat ${seat}`);
  await user.click(within(row).getByRole('button', { name: /接管|代控/ }));
  await screen.findByText('测试代控');
}

beforeEach(() => {
  localStorage.clear();
});

describe('my turn, the question', () => {
  it('shows 24 cards and asks only whether I asked, with what it costs', async () => {
    await openTable(humanTable());
    expect(within(grid()).getAllByRole('button')).toHaveLength(24);
    expect(screen.getByRole('heading', { name: '轮到你了，问个是非问题' })).toBeInTheDocument();
    expect(screen.getByText('问了 +1 🍅，不问不加')).toBeInTheDocument();
    expect(keysBeside(TESTIDS.foreheadAsked)).toEqual(['我问完了', '不问']);
    // Opening a turn costs nothing.
    expect(screen.getByText('我的 🍅 0')).toBeInTheDocument();
    expect(screen.queryByText(/工具|认输/)).not.toBeInTheDocument();
  });

  it.each([
    ['我问完了', TESTIDS.foreheadAsked, true, 1],
    ['不问', TESTIDS.foreheadNotAsked, false, 0],
  ])('takes 「%s」 to the guess', async (_label, testId, asked, penalty) => {
    const user = userEvent.setup();
    const state = humanTable();
    const room = await openSettledTable(state);
    await user.click(key(testId));
    expect(await screen.findByRole('heading', { name: '要猜自己是谁吗？' })).toBeInTheDocument();
    expect(screen.getByText('猜错 +1 🍅，不猜不加')).toBeInTheDocument();
    expect(keysBeside(TESTIDS.foreheadPick)).toEqual(['我要猜', '不猜']);
    expect(screen.getByText(`我的 🍅 ${penalty}`)).toBeInTheDocument();
    expect(room.dispatch).toHaveBeenCalledExactlyOnceWith(
      { type: 'forehead.turn.ask', ...turnOf(state), asked },
      expect.objectContaining({ controlledSeat: null }),
    );
  });

  it('answers nothing until the new turn has been on screen for a moment', async () => {
    const state = answerForeheadTestAsk(humanTable(3), true);
    const room = await openTable(state);
    await onHeldClock(async (advance) => {
      await room.other('u3', { type: 'forehead.turn.pass', ...turnOf(state) });
      const pressBoth = () => {
        fireEvent.click(key(TESTIDS.foreheadAsked));
        fireEvent.click(key(TESTIDS.foreheadNotAsked));
      };
      pressBoth();
      await advance(ZONE_CONFIRM_ARM_DELAY_MS - 1);
      pressBoth();
      await advance(0);
      expect(room.sent()).toEqual([]);

      await advance(1);
      fireEvent.click(key(TESTIDS.foreheadAsked));
      await advance(0);
      expect(room.sent()).toEqual([
        { type: 'forehead.turn.ask', ...turnOf(room.authority()), asked: true },
      ]);
    });
  });

  it('never answers the next question with the second half of a double press', async () => {
    // Seat 1 has solved, so the host acts turn after turn and every step follows the last at once.
    const alone = playForeheadTestMove(
      startForeheadTestGame(buildForeheadTestLobby({ players: 2 }), 1),
      'solve',
    );
    const room = await openSettledTable(alone);
    const answers = () => room.sent().map(({ type }) => type);
    await onHeldClock(async (advance) => {
      const press = async (testId: string, waited: number) => {
        await advance(waited);
        fireEvent.click(key(testId));
        await advance(0);
      };
      await press(TESTIDS.foreheadNotAsked, 0);
      expect(answers()).toEqual(['forehead.turn.ask']);
      // 不猜 now stands where 不问 did.
      await press(TESTIDS.foreheadPass, ZONE_CONFIRM_ARM_DELAY_MS - 1);
      expect(answers()).toEqual(['forehead.turn.ask']);
      await press(TESTIDS.foreheadPass, 1);
      expect(answers()).toEqual(['forehead.turn.ask', 'forehead.turn.pass']);
      // And the next turn's 不问 stands where 不猜 did.
      await press(TESTIDS.foreheadNotAsked, ZONE_CONFIRM_ARM_DELAY_MS - 1);
      expect(answers()).toEqual(['forehead.turn.ask', 'forehead.turn.pass']);
      await press(TESTIDS.foreheadNotAsked, 1);
      expect(answers()).toEqual(['forehead.turn.ask', 'forehead.turn.pass', 'forehead.turn.ask']);
    });
  });

  it('never opens the pick with the second half of a double press on 我问完了', async () => {
    const room = await openSettledTable(humanTable());
    await onHeldClock(async (advance) => {
      fireEvent.click(key(TESTIDS.foreheadAsked));
      await advance(0);
      fireEvent.click(key(TESTIDS.foreheadPick));
      expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
      expect(room.sent()).toHaveLength(1);
      await advance(ZONE_CONFIRM_ARM_DELAY_MS);
      fireEvent.click(key(TESTIDS.foreheadPick));
      expect(key(TESTIDS.foreheadGuess)).toBeInTheDocument();
    });
  });
});

describe('my turn, the guess', () => {
  it('ends the turn for nothing with 不猜', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    const room = await openSettledTable(state);
    await user.click(key(TESTIDS.foreheadPass));
    expect(
      await screen.findByRole('heading', { name: '点牌排除不可能的选项' }),
    ).toBeInTheDocument();
    expect(screen.getByText('我的 🍅 0')).toBeInTheDocument();
    expect(room.dispatch).toHaveBeenCalledExactlyOnceWith(
      { type: 'forehead.turn.pass', ...turnOf(state) },
      expect.objectContaining({ controlledSeat: null }),
    );
  });

  it('reopens the pick when 取消 is pressed twice, instead of ending the turn', async () => {
    const user = userEvent.setup();
    const room = await openSettledTable(guessTable());
    const firstKey = () => {
      const row = (screen.queryByTestId(TESTIDS.foreheadPick) ?? key(TESTIDS.foreheadCancelPick))
        .parentElement;
      const button = row?.querySelector('button');
      if (button == null) throw new Error('expected a row of keys');
      return button;
    };
    await user.click(firstKey());
    expect(key(TESTIDS.foreheadGuess)).toBeInTheDocument();
    await user.click(firstKey());
    expect(key(TESTIDS.foreheadPick)).toBeInTheDocument();
    await user.click(firstKey());
    expect(key(TESTIDS.foreheadGuess)).toBeInTheDocument();
    expect(room.sent()).toEqual([]);
  });

  it('sends a guess only after the named confirmation, once', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    const room = await openSettledTable(state);
    const answerId = answerOf(state, 0);
    const otherId = missOf(state, 0);
    await user.click(key(TESTIDS.foreheadPick));
    expect(screen.getByRole('heading', { name: '选一张你认为是自己的牌' })).toBeInTheDocument();
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent('确认猜测');

    await user.click(card(otherId));
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(`确认猜${wordOf(otherId)}`);
    await user.click(card(answerId));
    expect(card(otherId)).toHaveAccessibleName(`${wordOf(otherId)}，点按选择`);
    expect(card(answerId)).toHaveAccessibleName(`${wordOf(answerId)}，已选中，点按取消`);
    await user.click(card(answerId));
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    await user.click(card(answerId));
    expect(room.sent()).toEqual([]);

    await user.click(key(TESTIDS.foreheadGuess));
    await closeAnnouncement(user);
    expect(screen.getByRole('heading', { name: '你猜中了，继续帮大家回答' })).toBeInTheDocument();
    expect(room.dispatch).toHaveBeenCalledExactlyOnceWith(
      { type: 'forehead.turn.guess', ...turnOf(state), cardId: answerId },
      expect.objectContaining({ controlledSeat: null }),
    );
    const own = key(TESTIDS.foreheadOwnCard);
    expect(own).toHaveTextContent(wordOf(answerId));
    // It asked nothing, and solving adds nothing.
    expect(own).toHaveTextContent('累计惩罚 0 次');
    // The guess key that had the focus is gone; once the celebration closes, the answer has it.
    await waitFor(() => expect(own).toHaveFocus());
  });

  it('holds the pick, its cards and every key until a slow answer arrives', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    const room = await openSettledTable(state);
    const wrongId = missOf(state, 0);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(wrongId));
    const arrive = room.holdNext();
    await user.click(key(TESTIDS.foreheadGuess));
    expect(key(TESTIDS.foreheadGuess)).toHaveAttribute('aria-busy', 'true');
    expect(key(TESTIDS.foreheadCancelPick)).toBeDisabled();

    await user.click(key(TESTIDS.foreheadGuess));
    await user.click(key(TESTIDS.foreheadCancelPick));
    await user.click(card(answerOf(state, 0)));
    leaveApp();
    // Still the same guess on its way, not a fresh turn that hides it.
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(`确认猜${wordOf(wrongId)}`);
    expect(room.dispatch).toHaveBeenCalledTimes(1);

    await arrive();
    await waitFor(() => expect(card(wrongId)).toHaveAccessibleName(/，猜错$/));
    expect(room.dispatch).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
  });

  it.each([
    ['while away', true, true],
    ['after coming back', true, false],
    ['without leaving', false, false],
  ])(
    'drops a guess that never arrived only if the player left: %s',
    async (_when, leaves, isAway) => {
      const user = userEvent.setup();
      const state = guessTable();
      const room = await openSettledTable(state);
      await user.click(key(TESTIDS.foreheadPick));
      await user.click(card(missOf(state, 0)));
      let fail: () => void = () => undefined;
      room.dispatch.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            fail = () => resolve(undeliveredRoomCommand());
          }),
      );
      await user.click(key(TESTIDS.foreheadGuess));
      if (leaves) leaveApp();
      const visibility = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue(isAway ? 'hidden' : 'visible');
      await act(async () => fail());
      visibility.mockRestore();
      if (leaves) {
        expect(key(TESTIDS.foreheadPick)).toBeEnabled();
        expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
      } else {
        expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(`确认猜${wordOf(missOf(state, 0))}`);
      }
    },
  );

  it('cancels a pick without a command and starts the next one empty', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    const room = await openSettledTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(answerOf(state, 0)));
    await user.click(key(TESTIDS.foreheadCancelPick));
    expect(screen.getByRole('heading', { name: '要猜自己是谁吗？' })).toBeInTheDocument();
    await user.click(key(TESTIDS.foreheadPick));
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    expect(room.sent()).toEqual([]);
  });

  it('drops an unsent pick when the app goes to the background', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    await openSettledTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(missOf(state, 0)));
    leaveApp();
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    expect(key(TESTIDS.foreheadPick)).toBeInTheDocument();
  });

  it('drops an unsent pick when the turn moves on', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    const room = await openSettledTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(missOf(state, 0)));
    for (const seat of [0, 1, 2, 3]) {
      expect(turnOf(room.authority()).seat).toBe(seat);
      await room.other('host', { type: 'forehead.turn.skip', ...turnOf(room.authority()) });
      expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    }
    await room.other('host', {
      type: 'forehead.turn.ask',
      ...turnOf(room.authority()),
      asked: false,
    });
    expect(key(TESTIDS.foreheadPick)).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
  });

  it('locks a wrong card, tells only the guesser its name and ends the turn', async () => {
    const user = userEvent.setup();
    const state = guessTable();
    await openSettledTable(state);
    const wrongId = missOf(state, 0);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(wrongId));
    await user.click(key(TESTIDS.foreheadGuess));
    expect(await screen.findByText(`${wordOf(wrongId)}猜错了，+1 🍅`)).toBeInTheDocument();
    expect(card(wrongId)).toHaveAccessibleName(`${wordOf(wrongId)}，猜错`);
    expect(card(wrongId)).toBeDisabled();
    expect(screen.queryByTestId(TESTIDS.foreheadPick)).not.toBeInTheDocument();
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
    expect(screen.getByText('我的 🍅 1')).toBeInTheDocument();
  });

  it('offers no card that was crossed out or guessed wrong', async () => {
    const user = userEvent.setup();
    const missed = passForeheadTurnTo(playForeheadTestMove(humanTable(), 'miss'), 0);
    const markedId = missOf(missed, 0);
    const state = answerForeheadTestAsk(setForeheadTestMarks(missed, 0, [markedId]), false);
    await openSettledTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    const locked = within(grid())
      .getAllByRole('button')
      .filter((button) => button.hasAttribute('disabled'))
      .map((button) => button.getAttribute('aria-label'));
    expect(locked).toHaveLength(2);
    expect(locked).toContain(`${wordOf(markedId)}，已排除`);
    expect(locked).toContainEqual(expect.stringMatching(/，猜错$/));
  });

  it('offers to restore the crossed-out cards when nothing is left to pick', async () => {
    const user = userEvent.setup();
    const missed = passForeheadTurnTo(playForeheadTestMove(humanTable(), 'miss'), 0);
    // The wrong card drops out of the list by itself.
    const marked = setForeheadTestMarks(missed, 0, candidatesOf(missed));
    const room = await openSettledTable(answerForeheadTestAsk(marked, false));
    expect(screen.getByText('可选 0/24')).toBeInTheDocument();
    await user.click(key(TESTIDS.foreheadPick));
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '恢复手动排除' }));
    // The wrong card stays locked.
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent('确认猜测');
    expect(room.sent()).toEqual([
      {
        type: 'forehead.marks.set',
        gameSequence: missed.gameSequence,
        expectedPhase: 'playing',
        seat: 0,
        excludedIds: [],
      },
    ]);
  });
});

describe('waiting', () => {
  it('names the acting player and offers no answer, only cards to rule out', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const markedId = missOf(state, 0);
    await openTable(state);
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('轮到 3 号小林');
    expect(screen.getByRole('heading', { name: '点牌排除不可能的选项' })).toBeInTheDocument();
    for (const testId of [
      TESTIDS.foreheadAsked,
      TESTIDS.foreheadNotAsked,
      TESTIDS.foreheadPick,
      TESTIDS.foreheadPass,
    ]) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
    await user.click(card(markedId));
    expect(card(markedId)).toHaveAccessibleName(`${wordOf(markedId)}，已排除，点按恢复`);
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
    await user.click(card(markedId));
    expect(card(markedId)).toHaveAccessibleName(`${wordOf(markedId)}，点按排除`);
    expect(screen.getByText('可选 24/24')).toBeInTheDocument();
  });

  it('leaves room under the list only on the screens without a footer', async () => {
    const state = humanTable();
    const solved = playForeheadTestMove(state, 'solve');
    for (const [viewer, table, isLast] of [
      ['host', state, false],
      ['u1', state, true],
      ['host', solved, true],
      ['visitor', state, true],
      ['u1', removeForeheadTestSeat(state, 1), true],
    ] as const) {
      const room = await openTable(table, viewer);
      expect(key(TESTIDS.foreheadScroll).hasAttribute('data-last')).toBe(isLast);
      room.view.unmount();
    }
  });
});

describe('crossed-out cards', () => {
  it('shows every press at once and sends the whole list, one command at a time', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = await openTable(state);
    const [earlier, later] = twoMisses(state);
    const marks = (excludedIds: readonly string[]) => [
      {
        type: 'forehead.marks.set',
        gameSequence: state.gameSequence,
        expectedPhase: 'playing',
        seat: 0,
        excludedIds,
      },
      { controlledSeat: null, label: '保存排除', durable: false },
    ];
    const arrive = room.holdNext();
    await user.click(card(later));
    await user.click(card(earlier));
    for (const cardId of [earlier, later]) {
      expect(card(cardId)).toHaveAccessibleName(`${wordOf(cardId)}，已排除，点按恢复`);
    }
    expect(screen.getByText('可选 22/24')).toBeInTheDocument();
    expect(room.dispatch.mock.calls).toEqual([marks([later])]);

    await arrive();
    // In the order the cards stand, not the order they were pressed.
    expect(room.dispatch.mock.calls).toEqual([marks([later]), marks([earlier, later])]);
    expect(screen.getByText('可选 22/24')).toBeInTheDocument();
  });

  it('puts a card back and says so when the mark never reached the room', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const markedId = missOf(state, 0);
    const room = await openTable(state);
    room.dispatch.mockResolvedValueOnce(undeliveredRoomCommand());
    await user.click(card(markedId));
    expect(await screen.findByText('保存排除失败')).toBeInTheDocument();
    expect(card(markedId)).toHaveAccessibleName(`${wordOf(markedId)}，点按排除`);
  });

  it('shows the marks the room keeps, also those made on another device', async () => {
    const state = humanTable(2);
    const [first, second] = twoMisses(state);
    const room = await openTable(setForeheadTestMarks(state, 0, [first]));
    expect(card(first)).toHaveAccessibleName(/，已排除/);
    await room.other('host', {
      type: 'forehead.marks.set',
      gameSequence: state.gameSequence,
      expectedPhase: 'playing',
      seat: 0,
      excludedIds: [second],
    });
    expect(card(first)).toHaveAccessibleName(/，点按排除$/);
    expect(card(second)).toHaveAccessibleName(/，已排除/);
    expect(room.sent()).toEqual([]);
  });

  it('locks a crossed-out card once the room says it is wrong', async () => {
    const guessing = guessTable();
    const wrongId = missOf(guessing, 0);
    const state = setForeheadTestMarks(guessing, 0, [wrongId]);
    const room = await openTable(state);
    // Another device of the same player guesses the marked card.
    await room.other('host', { type: 'forehead.turn.guess', ...turnOf(state), cardId: wrongId });
    expect(card(wrongId)).toHaveAccessibleName(`${wordOf(wrongId)}，猜错`);
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
  });
});

describe('看身份', () => {
  it('lists every seat in order, with a question mark for the card still being guessed', async () => {
    const user = userEvent.setup();
    // Seat 0 has one wrong card and one crossed out, seat 1 two crossed out; seat 1 acts.
    const missed = playForeheadTestMove(humanTable(), 'miss');
    const state = setForeheadTestMarks(
      setForeheadTestMarks(missed, 0, [missOf(missed, 0)]),
      1,
      candidatesOf(missed, 1).slice(0, 2),
    );
    await openTable(state);
    const sheet = await openIdentities(user);
    expect(
      within(sheet)
        .getAllByRole('listitem')
        .map((row) => row.dataset.testid),
    ).toEqual([0, 1, 2, 3].map(TESTIDS.foreheadPlayer));

    const own = within(player(0));
    expect(own.getByText('你')).toBeInTheDocument();
    expect(own.getByText('身份保密')).toBeInTheDocument();
    expect(picturesIn(player(0))).toEqual([]);
    for (const seat of [1, 2, 3]) {
      const other = within(player(seat));
      expect(other.getByText(wordOf(answerOf(state, seat)))).toBeInTheDocument();
      expect(picturesIn(player(seat))).toEqual([getForeheadCardArt(answerOf(state, seat))]);
      expect(other.queryByText('身份保密')).not.toBeInTheDocument();
      expect(other.queryByText('你')).not.toBeInTheDocument();
    }
    for (const [seat, progress, penalty, ruledOut] of [
      [0, '等待', 2, 2],
      [1, '行动中', 0, 2],
      [2, '等待', 0, 0],
      [3, '等待', 0, 0],
    ] as const) {
      expect(player(seat)).toHaveTextContent(
        `累计惩罚 ${penalty} 次${progress}已排除 ${ruledOut} 张`,
      );
    }
    // The sheet is where the answer would leak: neither its word nor its picture is in it.
    expect(within(sheet).queryByText(wordOf(answerOf(state, 0)))).not.toBeInTheDocument();
    expect(picturesIn(sheet)).not.toContain(getForeheadCardArt(answerOf(state, 0)));

    await user.click(within(sheet).getByRole('button', { name: '关闭身份列表' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('names my own card too once I have solved it', async () => {
    const user = userEvent.setup();
    const state = playForeheadTestMove(humanTable(), 'solve');
    await openTable(state);
    await openIdentities(user);
    const own = within(player(0));
    expect(own.getByText(wordOf(answerOf(state, 0)))).toBeInTheDocument();
    expect(own.getByText('你')).toBeInTheDocument();
    expect(own.getByText('已猜中')).toBeInTheDocument();
    // Only a seat still guessing is still ruling cards out.
    expect(own.queryByText(/已排除/)).not.toBeInTheDocument();
    expect(screen.queryByText('身份保密')).not.toBeInTheDocument();
  });
});

describe('solved, watching and removed', () => {
  it('keeps the cards as they were left after solving, to read and not to press', async () => {
    const missed = passForeheadTurnTo(playForeheadTestMove(humanTable(), 'miss'), 0);
    const markedId = missOf(missed, 0);
    const answerId = answerOf(missed, 0);
    const state = playForeheadTestMove(setForeheadTestMarks(missed, 0, [markedId]), 'solve');
    await openTable(state);

    expect(screen.getByRole('heading', { name: '你猜中了，继续帮大家回答' })).toBeInTheDocument();
    expect(key(TESTIDS.foreheadOwnCard)).toHaveTextContent(wordOf(answerId));
    // Two questions and one wrong guess.
    expect(key(TESTIDS.foreheadOwnCard)).toHaveTextContent('累计惩罚 3 次');
    expect(within(grid()).getAllByRole('listitem')).toHaveLength(24);
    expect(within(grid()).queryByRole('button')).not.toBeInTheDocument();
    expect(card(answerId)).toHaveTextContent(`${wordOf(answerId)}猜中`);
    expect(card(markedId)).toHaveTextContent(`${wordOf(markedId)}已排除`);
    expect(within(grid()).getAllByText('猜错')).toHaveLength(1);
    // Nothing is left to choose, so nothing counts it.
    expect(screen.queryByText(/^可选/)).not.toBeInTheDocument();
  });

  it.each([
    ['a spectator', 'visitor', '正在旁观，下一局可以入座', (state: ForeheadState) => state],
    [
      'a removed player',
      'u1',
      '房主已将你移出座位',
      (state: ForeheadState) => removeForeheadTestSeat(state, 1),
    ],
  ])('shows %s the public progress and no identity', async (_who, viewer, title, arrange) => {
    const missed = playForeheadTestMove(humanTable(), 'miss');
    const marked = setForeheadTestMarks(missed, 2, candidatesOf(missed, 2).slice(0, 3));
    await openTable(arrange(marked), viewer);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    const table = within(screen.getByRole('list', { name: '本局进度' }));
    expect(table.getAllByRole('listitem')).toHaveLength(4);
    expect(player(0)).toHaveTextContent('累计惩罚 2 次等待已排除 1 张');
    expect(player(2)).toHaveTextContent('已排除 3 张');
    expect(player(3)).toHaveTextContent('累计惩罚 0 次等待已排除 0 张');
    for (const seat of [0, 1, 2, 3]) expect(picturesIn(player(seat))).toEqual([]);
    // No card of the pack at all: neither an identity nor somebody's candidate or guess.
    const text = document.body.textContent;
    expect(getForeheadDeck('animals').filter((entry) => text.includes(entry.name))).toEqual([]);
    expect(screen.queryByRole('group', { name: '候选牌' })).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.foreheadShowIdentities)).not.toBeInTheDocument();
  });

  it('takes the cards away at once when the host removes the viewer', async () => {
    const state = humanTable();
    const room = await openTable(state, 'u1');
    expect(grid()).toBeInTheDocument();
    await room.other('host', {
      type: 'forehead.player.remove',
      gameSequence: state.gameSequence,
      expectedPhase: 'playing',
      seat: 1,
      expectedUserId: 'u1',
    });
    expect(screen.getByRole('heading', { name: '房主已将你移出座位' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '候选牌' })).not.toBeInTheDocument();
    expect(player(1)).toHaveTextContent('已退出');
    expect(player(1)).not.toHaveTextContent('已排除');
  });
});

describe('a controlled test seat', () => {
  it('answers as that seat, from 25 cards that include the host card', async () => {
    const user = userEvent.setup();
    const state = botTable(2);
    const room = await openTable(state);
    await takeOver(user, 2);
    expect(within(grid()).getAllByRole('button')).toHaveLength(25);
    expect(card(answerOf(state, 0))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '轮到 3 号了，问个是非问题' })).toBeInTheDocument();
    expect(screen.getByText('3 号的 🍅 0')).toBeInTheDocument();

    await settleStep();
    await user.click(key(TESTIDS.foreheadAsked));
    expect(
      await screen.findByRole('heading', { name: '3 号要猜自己是谁吗？' }),
    ).toBeInTheDocument();
    expect(screen.getByText('3 号的 🍅 1')).toBeInTheDocument();
    await settleStep();
    await user.click(key(TESTIDS.foreheadPass));
    expect(
      await screen.findByRole('heading', { name: '点牌排除不可能的选项' }),
    ).toBeInTheDocument();
    expect(room.dispatch.mock.calls).toEqual([
      [
        { type: 'forehead.turn.ask', ...turnOf(state), asked: true },
        expect.objectContaining({ controlledSeat: 2 }),
      ],
      [
        { type: 'forehead.turn.pass', ...turnOf(state) },
        expect.objectContaining({ controlledSeat: 2 }),
      ],
    ]);
  });

  it('crosses out its own cards and leaves the host marks alone', async () => {
    const user = userEvent.setup();
    const table = botTable();
    const [hostMark, botMark] = twoMisses(table);
    const room = await openTable(setForeheadTestMarks(table, 0, [hostMark]));
    await takeOver(user, 2);
    expect(screen.getByText('可选 25/25')).toBeInTheDocument();
    await user.click(card(botMark));
    expect(screen.getByText('可选 24/25')).toBeInTheDocument();
    expect(room.dispatch.mock.calls).toEqual([
      [
        {
          type: 'forehead.marks.set',
          gameSequence: table.gameSequence,
          expectedPhase: 'playing',
          seat: 2,
          excludedIds: [botMark],
        },
        { controlledSeat: 2, label: '保存排除', durable: false },
      ],
    ]);

    await user.click(key(TESTIDS.controlledSeatReleaseButton));
    await waitFor(() => expect(screen.queryByText('测试代控')).not.toBeInTheDocument());
    expect(card(hostMark)).toHaveAccessibleName(/，已排除/);
    expect(card(botMark)).toHaveAccessibleName(/，点按排除$/);
  });

  it('never shows the host who they are in 看身份', async () => {
    const user = userEvent.setup();
    const state = botTable();
    await openTable(state);
    await takeOver(user, 2);
    const sheet = await openIdentities(user);
    // The seat's own card, and the host's: the host is still guessing it.
    for (const seat of [0, 2]) {
      expect(within(player(seat)).getByText('身份保密')).toBeInTheDocument();
      expect(picturesIn(player(seat))).toEqual([]);
    }
    expect(within(player(2)).getByText('代控')).toBeInTheDocument();
    expect(within(sheet).getAllByText('代控')).toHaveLength(1);
    expect(within(sheet).queryByText('你')).not.toBeInTheDocument();
    for (const seat of [1, 3]) {
      expect(within(player(seat)).getByText(wordOf(answerOf(state, seat)))).toBeInTheDocument();
    }
    expect(within(sheet).queryByText(wordOf(answerOf(state, 0)))).not.toBeInTheDocument();
    expect(picturesIn(sheet)).not.toContain(getForeheadCardArt(answerOf(state, 0)));
  });

  it('names the card of a test seat that has solved, and still not the host card', async () => {
    const user = userEvent.setup();
    const state = answerForeheadTestAsk(botTable(2), false);
    const room = await openTable(state);
    await takeOver(user, 2);
    await room.other(
      'host',
      { type: 'forehead.turn.guess', ...turnOf(state), cardId: answerOf(state, 2) },
      2,
    );
    await closeAnnouncement(user);
    expect(screen.getByRole('heading', { name: '3 号已猜中' })).toBeInTheDocument();
    expect(key(TESTIDS.foreheadOwnCard)).toHaveTextContent(wordOf(answerOf(state, 2)));
    await openIdentities(user);
    expect(within(player(2)).getByText(wordOf(answerOf(state, 2)))).toBeInTheDocument();
    expect(within(player(2)).getByText('代控')).toBeInTheDocument();
    expect(within(player(0)).getByText('身份保密')).toBeInTheDocument();
  });
});
