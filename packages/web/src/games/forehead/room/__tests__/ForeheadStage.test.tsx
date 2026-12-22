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
import {
  buildForeheadTestLobby,
  getForeheadTestAnswer,
  getForeheadTestMiss,
  passForeheadTurnTo,
  playForeheadTestMove,
  removeForeheadTestSeat,
  startForeheadTestGame,
  surrenderForeheadTestSeat,
} from '@/test-utils/foreheadState';
import { undeliveredRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { type RenderedForeheadRoom, renderForeheadRoom } from './renderForeheadRoom';

vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentAvatarTile: () => null,
  ResidentSceneLayer: () => null,
}));

/** Four humans; seat 0 (the host) acts. */
const humanTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), seat);
/** The host, `u1` and two test seats; `seat` acts. */
const botTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby(), seat);

const nameOf = (state: ForeheadState, seat: number) =>
  getForeheadCard(getForeheadTestAnswer(state, seat)).name;
const missOf = (state: ForeheadState, seat: number) => getForeheadTestMiss(state, seat);

const card = (cardId: string) => screen.getByTestId(TESTIDS.foreheadCard(cardId));
const grid = () => screen.getByRole('group', { name: '候选牌' });
const key = (testId: string) => screen.getByTestId(testId);

/** The one card seat 0 has missed so far. */
function wrongOf(state: ForeheadState): string {
  if (state.phase.kind !== 'playing') throw new Error('No Forehead game runs');
  const wrongId = state.phase.match.players[0]?.wrongIds[0];
  if (wrongId === undefined) throw new Error('Seat 0 has missed nothing');
  return wrongId;
}

/** Waits until a turn that just began can be passed. */
const settleTurn = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, ZONE_CONFIRM_ARM_DELAY_MS + 50);
      }),
  );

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

function turnOf(state: ForeheadState) {
  if (state.phase.kind !== 'playing') throw new Error('expected a running game');
  const { turnSequence, order, cursor } = state.phase.match;
  const seat = order[cursor];
  if (seat === undefined) throw new Error('expected an acting seat');
  return { gameSequence: state.gameSequence, turnSequence, seat };
}

beforeEach(() => {
  localStorage.clear();
});

describe('my turn', () => {
  it('shows 24 candidates, everyone else and two keys, and never my own card apart', async () => {
    const state = humanTable();
    await openTable(state);
    expect(within(grid()).getAllByRole('button')).toHaveLength(24);
    expect(screen.getByRole('heading', { name: '轮到你了，问个是非问题' })).toBeInTheDocument();
    for (const seat of [1, 2, 3]) {
      expect(screen.getByTestId(TESTIDS.foreheadPlayer(seat))).toHaveTextContent(
        nameOf(state, seat),
      );
    }
    expect(screen.queryByTestId(TESTIDS.foreheadPlayer(0))).not.toBeInTheDocument();
    const keys = key(TESTIDS.foreheadPick).parentElement;
    if (keys === null) throw new Error('expected a row of keys');
    expect(
      within(keys)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['猜一个', '本轮不猜']);
    expect(screen.queryByText('我要问')).not.toBeInTheDocument();
  });

  it('counts the question as asked the moment the turn starts, without a press', async () => {
    const state = humanTable(3);
    const room = await openTable(state);
    expect(screen.getByText('我的 💩 0')).toBeInTheDocument();
    await room.other('u3', { type: 'forehead.turn.pass', ...turnOf(state) });
    expect(screen.getByRole('heading', { name: '轮到你了，问个是非问题' })).toBeInTheDocument();
    expect(screen.getByText('已自动 +1 💩，听完回答再选')).toBeInTheDocument();
    expect(screen.getByText('我的 💩 1')).toBeInTheDocument();
    expect(room.sent()).toEqual([]);
  });

  it('passes on one press', async () => {
    const user = userEvent.setup();
    const room = await openTable(humanTable());
    await settleTurn();
    await user.click(key(TESTIDS.foreheadPass));
    await waitFor(() => expect(screen.queryByTestId(TESTIDS.foreheadPass)).not.toBeInTheDocument());
    expect(room.sent().map((command) => command.type)).toEqual(['forehead.turn.pass']);
  });

  it('never passes the next turn with the second half of a double press', async () => {
    // Seat 1 has solved, so the host acts turn after turn.
    const alone = playForeheadTestMove(
      startForeheadTestGame(buildForeheadTestLobby({ players: 2 }), 1),
      'solve',
    );
    const room = await openTable(alone);
    await settleTurn();
    // From here the clock moves only when told to, however slow the machine is.
    vi.useFakeTimers();
    try {
      const pressPass = async (waited: number) => {
        await act(() => vi.advanceTimersByTimeAsync(waited));
        fireEvent.click(key(TESTIDS.foreheadPass));
        await act(() => vi.advanceTimersByTimeAsync(0));
      };
      expect(screen.getByText('我的 💩 1')).toBeInTheDocument();
      await pressPass(0);
      expect(screen.getByText('我的 💩 2')).toBeInTheDocument();
      await pressPass(ZONE_CONFIRM_ARM_DELAY_MS - 1);
      expect(room.sent()).toHaveLength(1);
      expect(screen.getByText('我的 💩 2')).toBeInTheDocument();
      // On purpose, a moment later, it is a new turn like any other.
      await pressPass(1);
      expect(screen.getByText('我的 💩 3')).toBeInTheDocument();
      expect(room.sent()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reopens the pick when 取消 is pressed twice, instead of passing', async () => {
    const user = userEvent.setup();
    const room = await openTable(humanTable());
    await settleTurn();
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
    const state = humanTable();
    const room = await openTable(state);
    const answerId = getForeheadTestAnswer(state, 0);
    const otherId = missOf(state, 0);
    await user.click(key(TESTIDS.foreheadPick));
    expect(screen.getByRole('heading', { name: '选一张你认为是自己的牌' })).toBeInTheDocument();
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent('确认猜测');

    await user.click(card(otherId));
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(`确认猜${getForeheadCard(otherId).name}`);
    await user.click(card(answerId));
    expect(card(otherId)).toHaveAccessibleName(`${getForeheadCard(otherId).name}，点按选择`);
    expect(card(answerId)).toHaveAccessibleName(`${nameOf(state, 0)}，已选中，点按取消`);
    await user.click(card(answerId));
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    await user.click(card(answerId));
    expect(room.sent()).toEqual([]);

    await user.click(key(TESTIDS.foreheadGuess));
    expect(
      await screen.findByRole('heading', { name: '你猜中了，继续帮大家回答' }),
    ).toBeInTheDocument();
    expect(room.sent()).toEqual([
      { type: 'forehead.turn.guess', ...turnOf(state), cardId: answerId },
    ]);
    const own = key(TESTIDS.foreheadOwnCard);
    expect(own).toHaveTextContent(nameOf(state, 0));
    // Its one turn; solving adds nothing.
    expect(own).toHaveTextContent('累计惩罚 1 次');
    expect(own).toHaveFocus();
    expect(screen.queryByTestId(TESTIDS.foreheadToolsButton)).not.toBeInTheDocument();
  });

  it('holds the pick, its cards and every key until a slow answer arrives', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const room = await openTable(state);
    const wrongId = missOf(state, 0);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(wrongId));
    const arrive = room.holdNext();
    await user.click(key(TESTIDS.foreheadGuess));
    expect(key(TESTIDS.foreheadGuess)).toHaveAttribute('aria-busy', 'true');
    expect(key(TESTIDS.foreheadCancelPick)).toBeDisabled();

    await user.click(key(TESTIDS.foreheadGuess));
    await user.click(key(TESTIDS.foreheadCancelPick));
    await user.click(card(getForeheadTestAnswer(state, 0)));
    leaveApp();
    // Still the same guess on its way, not a fresh turn that hides it.
    expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(`确认猜${getForeheadCard(wrongId).name}`);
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
      const state = humanTable();
      const room = await openTable(state);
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
        expect(key(TESTIDS.foreheadGuess)).toHaveTextContent(
          `确认猜${getForeheadCard(missOf(state, 0)).name}`,
        );
      }
    },
  );

  it('cancels a pick without a command and keeps the marks', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const room = await openTable(state);
    const markedId = missOf(state, 0);
    await user.click(card(markedId));
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(getForeheadTestAnswer(state, 0)));
    await user.click(key(TESTIDS.foreheadCancelPick));
    expect(card(markedId)).toHaveAccessibleName(
      `${getForeheadCard(markedId).name}，已排除，点按恢复`,
    );
    await user.click(key(TESTIDS.foreheadPick));
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    expect(room.sent()).toEqual([]);
  });

  it('drops an unsent pick when the app goes to the background', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    await openTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(missOf(state, 0)));
    leaveApp();
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    expect(key(TESTIDS.foreheadPick)).toBeInTheDocument();
  });

  it('drops an unsent pick when the turn moves on', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const room = await openTable(state);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(missOf(state, 0)));
    await room.other('host', { type: 'forehead.turn.skip', ...turnOf(state) });
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    for (const [seat, userId] of [
      [1, 'u1'],
      [2, 'u2'],
      [3, 'u3'],
    ] as const) {
      expect(turnOf(room.authority()).seat).toBe(seat);
      await room.other(userId, { type: 'forehead.turn.pass', ...turnOf(room.authority()) });
    }
    expect(key(TESTIDS.foreheadPick)).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
  });

  it('locks a wrong card, tells only the guesser its name and ends the turn', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    await openTable(state);
    const wrongId = missOf(state, 0);
    const { name } = getForeheadCard(wrongId);
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(wrongId));
    await user.click(key(TESTIDS.foreheadGuess));
    expect(await screen.findByText(`${name}猜错了，+1 💩`)).toBeInTheDocument();
    expect(card(wrongId)).toHaveAccessibleName(`${name}，猜错`);
    expect(card(wrongId)).toBeDisabled();
    expect(screen.queryByTestId(TESTIDS.foreheadPick)).not.toBeInTheDocument();
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
  });

  it('offers to restore the marks when nothing is left to pick', async () => {
    const state = humanTable();
    const room = await openTable(state);
    for (const button of within(grid()).getAllByRole('button')) fireEvent.click(button);
    expect(screen.getByText('可选 0/24')).toBeInTheDocument();
    fireEvent.click(key(TESTIDS.foreheadPick));
    expect(screen.queryByTestId(TESTIDS.foreheadGuess)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '恢复手动排除' }));
    expect(screen.getByText('可选 24/24')).toBeInTheDocument();
    expect(key(TESTIDS.foreheadGuess)).toBeDisabled();
    expect(room.sent()).toEqual([]);
  });
});

describe('waiting, helping and watching', () => {
  it('leaves room under the list only on the screens without a footer', async () => {
    const state = humanTable();
    const solved = playForeheadTestMove(state, 'solve');
    for (const [viewer, table, isLast] of [
      ['host', state, false],
      ['host', solved, true],
      ['visitor', state, true],
      ['u1', surrenderForeheadTestSeat(state, 1), true],
    ] as const) {
      const room = await openTable(table, viewer);
      expect(key(TESTIDS.foreheadScroll).hasAttribute('data-last')).toBe(isLast);
      room.view.unmount();
    }
  });

  it('names the acting player and offers no guess, but still sorts and jumps', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = await openTable(state);
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('轮到 3 号小林');
    expect(screen.getByRole('heading', { name: '点牌排除不可能的选项' })).toBeInTheDocument();
    for (const testId of [TESTIDS.foreheadPick, TESTIDS.foreheadPass]) {
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    }
    await user.click(card(missOf(state, 0)));
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(1))).toHaveTextContent('累计惩罚 0 次');
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(2))).toHaveTextContent('累计惩罚 1 次');
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(2))).toHaveTextContent('行动中');

    await user.click(key(TESTIDS.foreheadShowIdentities));
    expect(screen.getByRole('group', { name: '其他人的身份' })).toHaveFocus();
    await user.click(key(TESTIDS.foreheadShowCandidates));
    expect(screen.getByRole('group', { name: '候选牌' })).toHaveFocus();
    expect(room.sent()).toEqual([]);
  });

  it('keeps the cards as they were left after solving, to read and not to press', async () => {
    const user = userEvent.setup();
    const missed = passForeheadTurnTo(playForeheadTestMove(humanTable(), 'miss'), 0);
    const wrongId = wrongOf(missed);
    const room = await openTable(missed);
    const markedId = missOf(missed, 0);
    const answerId = getForeheadTestAnswer(missed, 0);
    await user.click(card(markedId));
    await user.click(key(TESTIDS.foreheadPick));
    await user.click(card(answerId));
    await user.click(key(TESTIDS.foreheadGuess));

    expect(await screen.findByTestId(TESTIDS.foreheadOwnCard)).toHaveTextContent(nameOf(missed, 0));
    expect(within(grid()).getAllByRole('listitem')).toHaveLength(24);
    expect(within(grid()).queryByRole('button')).not.toBeInTheDocument();
    expect(card(answerId)).toHaveTextContent(`${nameOf(missed, 0)}猜中`);
    expect(card(wrongId)).toHaveTextContent(`${getForeheadCard(wrongId).name}猜错`);
    expect(card(markedId)).toHaveTextContent(`${getForeheadCard(markedId).name}已排除`);
    // Nothing is left to choose, so nothing counts it.
    expect(screen.queryByText(/^可选/)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(1))).toHaveTextContent(nameOf(missed, 1));

    await user.click(key(TESTIDS.foreheadShowIdentities));
    expect(screen.getByRole('group', { name: '其他人的身份' })).toHaveFocus();
    await user.click(key(TESTIDS.foreheadShowCandidates));
    expect(grid()).toHaveFocus();
    expect(room.sent().map((command) => command.type)).toEqual(['forehead.turn.guess']);
  });

  it('keeps answering after surrendering, without my own card', async () => {
    const state = surrenderForeheadTestSeat(humanTable(), 0);
    await openTable(state);
    expect(screen.getByRole('heading', { name: '已认输，本局不排名' })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(1))).toHaveTextContent(nameOf(state, 1));
    expect(screen.queryByText(nameOf(state, 0))).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.foreheadToolsButton)).not.toBeInTheDocument();
  });

  it.each([
    ['a spectator', humanTable(), 'visitor', '正在旁观，下一局可以入座'],
    ['a removed player', removeForeheadTestSeat(humanTable(), 1), 'u1', '房主已将你移出座位'],
  ])('shows %s the public progress and no identity', async (_who, state, viewer, title) => {
    await openTable(state, viewer);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    for (const seat of [0, 1, 2, 3]) {
      const player = screen.getByTestId(TESTIDS.foreheadPlayer(seat));
      expect(player).toHaveTextContent(`累计惩罚 ${seat === 0 ? 1 : 0} 次`);
      expect(within(player).queryByRole('img', { hidden: true })).not.toBeInTheDocument();
      expect(player.querySelector('img:not(.forehead-penalty-mark)')).toBeNull();
    }
    // No card of the pack at all: neither an identity nor somebody's candidate or guess.
    const text = document.body.textContent;
    expect(getForeheadDeck('animals').filter((entry) => text.includes(entry.name))).toEqual([]);
    expect(screen.queryByRole('group', { name: '候选牌' })).not.toBeInTheDocument();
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
  });
});

describe('personal tools', () => {
  it('restores every mark but no wrong card', async () => {
    const user = userEvent.setup();
    const missed = passForeheadTurnTo(playForeheadTestMove(humanTable(), 'miss'), 0);
    await openTable(missed);
    await user.click(card(missOf(missed, 0)));
    expect(screen.getByText('可选 22/24')).toBeInTheDocument();
    await user.click(key(TESTIDS.foreheadToolsButton));
    const sheet = await screen.findByRole('dialog', { name: '我的工具' });
    await user.click(within(sheet).getByRole('button', { name: '恢复全部' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
  });

  it('surrenders only after the question that says what it costs', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = await openTable(state);
    await user.click(key(TESTIDS.foreheadToolsButton));
    await user.click(await screen.findByTestId(TESTIDS.foreheadSurrender));
    const question = await screen.findByRole('alertdialog', { name: '认输？' });
    expect(question).toHaveTextContent('本局将不再猜牌，也不参加排名');
    expect(room.sent()).toEqual([]);
    await user.click(within(question).getByRole('button', { name: '认输' }));
    expect(await screen.findByRole('heading', { name: '已认输，本局不排名' })).toBeInTheDocument();
    expect(room.sent()).toEqual([
      {
        type: 'forehead.player.surrender',
        gameSequence: state.gameSequence,
        expectedPhase: 'playing',
        seat: 0,
      },
    ]);
  });

  it('withdraws an open question once the seat is removed', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const room = await openTable(state, 'u1');
    await user.click(key(TESTIDS.foreheadToolsButton));
    await user.click(await screen.findByTestId(TESTIDS.foreheadSurrender));
    await screen.findByRole('alertdialog', { name: '认输？' });
    await room.other('host', {
      type: 'forehead.player.remove',
      gameSequence: state.gameSequence,
      expectedPhase: 'playing',
      seat: 1,
      expectedUserId: 'u1',
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([]);
  });
});

describe('local marks', () => {
  it('survive a reload of the same game and end with it', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const markedId = missOf(state, 0);
    const first = await openTable(state);
    await user.click(card(markedId));
    first.view.unmount();

    const second = await openTable(state);
    expect(card(markedId)).toHaveAccessibleName(/已排除/);
    second.view.unmount();

    const nextGame = startForeheadTestGame(
      (() => {
        let next = state;
        while (next.phase.kind === 'playing') next = playForeheadTestMove(next, 'solve');
        return next;
      })(),
    );
    await openTable(nextGame);
    expect(screen.getByText('可选 24/24')).toBeInTheDocument();
  });

  it('say so when the stored marks cannot be read, and change nothing else', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const markedId = missOf(state, 0);
    const first = await openTable(state);
    await user.click(card(markedId));
    first.view.unmount();
    const [slot] = Object.keys(localStorage).filter((name) => name.includes('forehead:excluded:0'));
    if (slot === undefined) throw new Error('the mark was not stored');
    localStorage.setItem(slot, '{broken');

    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const second = await openTable(state);
    expect(await screen.findByText('手动排除的标记可能丢失')).toBeInTheDocument();
    expect(screen.getByText('可选 24/24')).toBeInTheDocument();
    expect(second.sent()).toEqual([]);
  });

  it('drop a marked card once the room says it is wrong', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const wrongId = missOf(state, 0);
    const room = await openTable(state);
    await user.click(card(wrongId));
    // Another device of the same player guesses the marked card.
    await room.other('host', { type: 'forehead.turn.guess', ...turnOf(state), cardId: wrongId });
    expect(card(wrongId)).toHaveAccessibleName(`${getForeheadCard(wrongId).name}，猜错`);
    expect(screen.getByText('可选 23/24')).toBeInTheDocument();
  });
});

describe('a controlled test seat', () => {
  async function takeOver(seat: number) {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /名单 4/ }));
    const roster = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    const row = within(roster)
      .getByText(`机器人${seat + 1}号`)
      .closest('li');
    if (row === null) throw new Error(`no roster row for seat ${seat}`);
    await user.click(within(row).getByRole('button', { name: /接管|代控/ }));
    return user;
  }

  it('shows 25 cards that include the host card, acts for the seat and keeps its own marks', async () => {
    const state = botTable(2);
    const room = await openTable(state);
    const markedId = missOf(state, 0);
    fireEvent.click(card(markedId));
    const user = await takeOver(2);
    expect(await screen.findByText('测试代控')).toBeInTheDocument();
    expect(within(grid()).getAllByRole('button')).toHaveLength(25);
    expect(card(getForeheadTestAnswer(state, 0))).toBeInTheDocument();
    // The host's own identity is never shown among the seat's neighbours.
    expect(screen.queryByTestId(TESTIDS.foreheadPlayer(0))).not.toBeInTheDocument();
    expect(screen.getByText('可选 25/25')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '轮到 3 号了，问个是非问题' })).toBeInTheDocument();
    expect(screen.getByText('3 号的 💩 1')).toBeInTheDocument();
    await settleTurn();
    await user.click(key(TESTIDS.foreheadPass));
    await waitFor(() => expect(screen.queryByTestId(TESTIDS.foreheadPass)).not.toBeInTheDocument());
    expect(room.dispatch).toHaveBeenCalledWith(
      { type: 'forehead.turn.pass', ...turnOf(state) },
      expect.objectContaining({ controlledSeat: 2 }),
    );

    // Back as oneself: the marks made before are still there.
    await user.click(key(TESTIDS.controlledSeatReleaseButton));
    await waitFor(() => expect(screen.queryByText('测试代控')).not.toBeInTheDocument());
    expect(card(markedId)).toHaveAccessibleName(/已排除/);
  });
});
