/** The room page around the stage: lobby, host management, removal, results and review. */
import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AccountInboxDeps } from '@/platform/inbox/AccountInbox';
import {
  buildForeheadTestLobby,
  endForeheadTestGame,
  getForeheadTestAnswer,
  playForeheadTestMove,
  removeForeheadTestSeat,
  startForeheadTestGame,
  tieForeheadTestGame,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';
import { undeliveredRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { renderForeheadRoom } from './renderForeheadRoom';

vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentAvatarTile: () => null,
  ResidentSceneLayer: () => null,
}));

vi.mock('@/features/account/services/accountApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/account/services/accountApi')>()),
  fetchUserProfile: async (userId: string) => ({
    displayName: userId === 'u2' ? '小林' : userId,
    level: 0,
    title: '新人',
    xp: 0,
    gamesPlayed: 0,
    unlockedItemCount: 0,
  }),
}));

const server = vi.hoisted(() => ({
  gamesPlayed: 0,
  isSettled: false,
  paths: [] as string[],
  deliver: undefined as AccountInboxDeps['deliver'] | undefined,
}));

vi.mock('@/platform/inbox/AccountInbox', () => ({
  AccountInbox: class {
    constructor({ deliver }: AccountInboxDeps) {
      server.deliver = deliver;
    }
    start() {}
    stop() {}
  },
}));

vi.mock('@/platform/http/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform/http/client')>();
  const json: typeof original.apiClient.json = async ({ path, decode }) => {
    const url = new URL(path, 'https://test.invalid');
    if (url.pathname.endsWith('/stats')) {
      server.paths.push(path);
      const stats = {
        gameType: 'forehead',
        gamesPlayed: server.gamesPlayed,
        solved: server.gamesPlayed,
        wins: 0,
        asks: 0,
        mistakes: 0,
      };
      return decode(
        url.searchParams.has('roundId')
          ? { stats, settlement: server.isSettled ? 'settled' : 'pending' }
          : stats,
      );
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  return { ...original, apiClient: { json } };
});

const humanTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), seat);

/** Opens the pack picker from the lobby's start key. */
async function openThemePicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: '开始游戏' }));
  return screen.findByRole('dialog', { name: '选词库' });
}

const tickedThemes = (picker: HTMLElement) =>
  within(picker)
    .getAllByRole('checkbox', { checked: true })
    .map((box) => box.getAttribute('aria-label'));

const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /^菜单/ }));
  return screen.findByRole('dialog', { name: '菜单' });
};

beforeEach(() => {
  localStorage.clear();
  server.gamesPlayed = 0;
  server.isSettled = false;
  server.paths.length = 0;
  server.deliver = undefined;
});

describe('lobby', () => {
  it('shows every chosen pack with its picture and names a table with test seats', async () => {
    renderForeheadRoom(buildForeheadTestLobby({ themes: ['animals', 'jobs'] }), 'host');
    const packs = within(await screen.findByTestId(TESTIDS.foreheadThemes)).getAllByRole(
      'listitem',
    );
    expect(packs.map((pack) => pack.textContent)).toEqual(['动物36 张', '职业36 张']);
    expect(packs.map((pack) => pack.querySelector('img')?.getAttribute('src'))).toEqual([
      expect.stringMatching(/A28/),
      expect.stringMatching(/J02/),
    ]);
    expect(screen.getByText('词库').nextElementSibling).toHaveTextContent('共 72 张');
    expect(screen.getByTestId(TESTIDS.foreheadTestNotice)).toHaveTextContent(
      '测试局，不计战绩和奖励',
    );
    expect(screen.queryByTestId(TESTIDS.foreheadNoSolverNotice)).not.toBeInTheDocument();
  });

  it('starts with the packs ticked in the picker, one command for the choice and the deal', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    await screen.findByTestId(TESTIDS.foreheadThemes);
    expect(screen.queryByTestId(TESTIDS.foreheadTestNotice)).not.toBeInTheDocument();
    const picker = await openThemePicker(user);
    expect(tickedThemes(picker)).toEqual(['动物']);
    expect(picker).toHaveTextContent('已选 1 个词库，共 36 张');
    const tiles = within(picker).getAllByRole('checkbox');
    expect(
      tiles.map((tile) => tile.closest('label')?.querySelector('img')?.getAttribute('src')),
    ).toEqual([/A28/, /I01/, /J02/].map((id) => expect.stringMatching(id) as unknown));
    for (const tile of tiles) expect(tile).toHaveAccessibleDescription('36 张');
    // Ticked last, sent in pack order.
    await user.click(within(picker).getByRole('checkbox', { name: '职业' }));
    await user.click(within(picker).getByRole('checkbox', { name: '日常物件' }));
    expect(picker).toHaveTextContent('已选 3 个词库，共 108 张');
    await user.click(within(picker).getByRole('checkbox', { name: '动物' }));
    expect(room.sent()).toEqual([]);
    await user.click(within(picker).getByRole('button', { name: '开始游戏' }));
    expect(await screen.findByTestId(TESTIDS.foreheadStage)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([
      {
        type: 'forehead.game.begin',
        gameSequence: 0,
        expectedPhase: 'lobby',
        themes: ['objects', 'jobs'],
      },
    ]);
    expect(room.authority().config.themes).toEqual(['objects', 'jobs']);

    // Back in the lobby the picker stays shut, and opens on the packs just played.
    await room.other('host', {
      type: 'forehead.game.restart',
      gameSequence: 1,
      expectedPhase: 'playing',
    });
    expect(await screen.findByTestId(TESTIDS.foreheadThemes)).toHaveTextContent('日常物件');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tickedThemes(await openThemePicker(user))).toEqual(['日常物件', '职业']);
  });

  it('cannot start without a pack, and 取消 changes nothing', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const picker = await openThemePicker(user);
    await user.click(within(picker).getByRole('checkbox', { name: '动物' }));
    expect(picker).toHaveTextContent('至少选择一个词库');
    expect(within(picker).getByRole('button', { name: '开始游戏' })).toBeDisabled();
    await user.click(within(picker).getByRole('checkbox', { name: '职业' }));
    await user.click(within(picker).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([]);
    expect(tickedThemes(await openThemePicker(user))).toEqual(['动物']);
  });

  it('holds the start while a seat is empty, also when its player leaves meanwhile', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const picker = await openThemePicker(user);
    await room.other('u3', { type: 'room.seat.leave' });
    expect(picker).toHaveTextContent('座位尚未坐满（还差 1 人）');
    expect(within(picker).getByRole('button', { name: '开始游戏' })).toBeDisabled();
    expect(room.sent()).toEqual([]);
  });

  it('says why it cannot start while the connection is down', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const picker = await openThemePicker(user);
    room.drop();
    expect(picker).toHaveTextContent('连接断开，恢复后才能开始');
    expect(within(picker).getByRole('button', { name: '开始游戏' })).toBeDisabled();
    expect(within(picker).getByRole('button', { name: '取消' })).toBeEnabled();
    expect(room.sent()).toEqual([]);
  });

  it('keeps the ticks while the start is on its way and after it did not arrive', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const picker = await openThemePicker(user);
    await user.click(within(picker).getByRole('checkbox', { name: '职业' }));
    let fail: () => void = () => undefined;
    room.dispatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          fail = () => resolve(undeliveredRoomCommand());
        }),
    );
    const start = within(picker).getByRole('button', { name: '开始游戏' });
    await user.click(start);
    expect(start).toHaveAttribute('aria-busy', 'true');
    expect(within(picker).getByRole('checkbox', { name: '动物' })).toBeDisabled();
    expect(within(picker).getByRole('button', { name: '取消' })).toBeDisabled();
    await act(async () => fail());
    expect(room.dispatch).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId(TESTIDS.foreheadThemePicker)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.foreheadThemeOption('jobs'))).toBeChecked();
    expect(screen.getByTestId(TESTIDS.foreheadThemeOption('animals'))).toBeEnabled();
  });

  it('gives a player who is not the host the packs to read and no picker', async () => {
    renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'u1');
    expect(await screen.findByTestId(TESTIDS.foreheadThemes)).toHaveTextContent('动物');
    expect(screen.queryByRole('button', { name: '开始游戏' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says why a game that nobody solved is over', async () => {
    renderForeheadRoom(voidForeheadTestGame(humanTable()), 'u1');
    expect(await screen.findByTestId(TESTIDS.foreheadNoSolverNotice)).toHaveTextContent(
      '本局无人猜中，已结束，不计战绩',
    );
  });
});

describe('host management during a game', () => {
  it('skips the named seat after a question that says what is kept', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = renderForeheadRoom(state, 'host');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('button', { name: '跳过本回合' }));
    const question = await screen.findByRole('alertdialog', { name: '跳过 3 号本回合？' });
    expect(question).toHaveTextContent('保留本回合已记的 1 枚罚签，下圈仍可行动');
    await user.click(within(question).getByRole('button', { name: '跳过' }));
    await waitFor(() =>
      expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('轮到 4 号小雨'),
    );
    expect(room.sent()).toEqual([
      {
        type: 'forehead.turn.skip',
        gameSequence: 1,
        turnSequence: state.phase.kind === 'playing' ? state.phase.match.turnSequence : -1,
        seat: 2,
      },
    ]);
  });

  it('withdraws the skip question when that turn ends first', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = renderForeheadRoom(state, 'host');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('button', { name: '跳过本回合' }));
    await screen.findByRole('alertdialog', { name: '跳过 3 号本回合？' });
    if (state.phase.kind !== 'playing') throw new Error('expected a running game');
    await room.other('u2', {
      type: 'forehead.turn.pass',
      gameSequence: 1,
      turnSequence: state.phase.match.turnSequence,
      seat: 2,
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([]);
  });

  it('restarts with the consequence of an unfinished game', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(humanTable(), 'host');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('button', { name: '重新开始' }));
    const question = await screen.findByRole('alertdialog', { name: '重新开始？' });
    expect(question).toHaveTextContent('不结算战绩与奖励');
    await user.click(within(question).getByRole('button', { name: '重新开始' }));
    expect(await screen.findByTestId(TESTIDS.foreheadThemes)).toBeInTheDocument();
    expect(room.sent()).toEqual([
      { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'playing' },
    ]);
  });

  it('gives a player neither skip nor restart', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(humanTable(), 'u1');
    const menu = await openMenu(user);
    expect(within(menu).queryByRole('button', { name: '跳过本回合' })).not.toBeInTheDocument();
    expect(within(menu).queryByRole('button', { name: '重新开始' })).not.toBeInTheDocument();
  });

  it('removes a seated player from the roster with name, seat and consequence', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(humanTable(), 'host');
    await user.click(await screen.findByRole('button', { name: /名单 4/ }));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(2)));
    await user.click(await screen.findByTestId(TESTIDS.playerProfileKickButton));
    const question = await screen.findByRole('alertdialog', { name: '将3号「小林」移出座位？' });
    expect(question).toHaveTextContent('转为旁观，本局不能再入座，也不参加排名');
    await user.click(within(question).getByRole('button', { name: '移出座位' }));
    expect(await screen.findByRole('button', { name: /名单 3/ })).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.foreheadPlayer(2))).toHaveTextContent('已退出');
    expect(room.sent()).toEqual([
      {
        type: 'forehead.player.remove',
        gameSequence: 1,
        expectedPhase: 'playing',
        seat: 2,
        expectedUserId: 'u2',
      },
    ]);
  });

  it('takes the removal question back once its consequence is no longer true', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const room = renderForeheadRoom(state, 'host');
    await user.click(await screen.findByRole('button', { name: /名单 4/ }));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(2)));
    await user.click(await screen.findByTestId(TESTIDS.playerProfileKickButton));
    expect(
      await screen.findByRole('alertdialog', { name: '将3号「小林」移出座位？' }),
    ).toHaveTextContent('也不参加排名');
    if (state.phase.kind !== 'playing') throw new Error('expected a running game');
    // The player solves while the host is still reading.
    await room.other('u2', {
      type: 'forehead.turn.guess',
      gameSequence: 1,
      turnSequence: state.phase.match.turnSequence,
      seat: 2,
      cardId: getForeheadTestAnswer(state, 2),
    });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([]);
    await user.click(screen.getByTestId(TESTIDS.playerProfileKickButton));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('已猜中的成绩和名次保留');
  });

  describe('of the test seat the host controls', () => {
    /** 3号 is the last seat still guessing, and the host acts for it. */
    async function controlLastSeat() {
      const user = userEvent.setup();
      let state = startForeheadTestGame(buildForeheadTestLobby(), 3);
      for (let solved = 0; solved < 3; solved += 1) state = playForeheadTestMove(state, 'solve');
      const room = renderForeheadRoom(state, 'host');
      await user.click(await screen.findByRole('button', { name: /名单 4/ }));
      const row = within(await screen.findByTestId(TESTIDS.roomStageRosterSheet))
        .getByText('机器人3号')
        .closest('li');
      if (row === null) throw new Error('no roster row for the test seat');
      await user.click(within(row).getByRole('button', { name: /接管/ }));
      await screen.findByTestId(TESTIDS.controlledSeatReleaseButton);
      return { user, state, room };
    }

    async function removeLastSeat(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(2)));
      await user.click(await screen.findByTestId(TESTIDS.playerProfileKickButton));
      const question = await screen.findByRole('alertdialog', {
        name: '将3号「机器人3号」移出座位？',
      });
      await user.click(within(question).getByRole('button', { name: '移出座位' }));
      await waitFor(() =>
        expect(screen.queryByTestId(TESTIDS.controlledSeatReleaseButton)).not.toBeInTheDocument(),
      );
    }

    it('gives up control and goes on to the result', async () => {
      const { user, room } = await controlLastSeat();
      await user.click(screen.getByRole('button', { name: /名单 4/ }));
      await removeLastSeat(user);
      expect(await screen.findByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
      expect(screen.getByTestId(TESTIDS.foreheadUnranked(2))).toHaveTextContent('退出');
      expect(room.sent().map((command) => command.type)).toEqual(['forehead.player.remove']);
    });

    it('gives up control on the result page, which stays as it was', async () => {
      const { user, state, room } = await controlLastSeat();
      if (state.phase.kind !== 'playing') throw new Error('expected a running game');
      await room.other(
        'host',
        {
          type: 'forehead.turn.guess',
          gameSequence: 1,
          turnSequence: state.phase.match.turnSequence,
          seat: 2,
          cardId: getForeheadTestAnswer(state, 2),
        },
        2,
      );
      await user.click(await screen.findByTestId(TESTIDS.foreheadSeatedPlayers));
      await removeLastSeat(user);
      expect(screen.getByTestId(TESTIDS.foreheadChampion(2))).toBeInTheDocument();
      expect(room.sent().map((command) => command.type)).toEqual(['forehead.player.remove']);
    });
  });

  it('offers a player no removal on the profile card', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(humanTable(), 'u1');
    await user.click(await screen.findByRole('button', { name: /名单 4/ }));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(2)));
    expect(await screen.findByRole('dialog', { name: '3号座位' })).toHaveTextContent('小林');
    expect(screen.queryByTestId(TESTIDS.playerProfileKickButton)).not.toBeInTheDocument();
  });
});

describe('results', () => {
  it('lists the champion, the ranks and the seats without one, with no way to act', async () => {
    const ended = endForeheadTestGame(humanTable());
    if (ended.phase.kind !== 'ended') throw new Error('expected an ended game');
    const { rows } = ended.phase.result;
    renderForeheadRoom(ended, 'u1');
    const result = await screen.findByTestId(TESTIDS.foreheadResult);
    const champion = within(result).getByTestId(TESTIDS.foreheadChampion(0));
    expect(champion).toHaveTextContent('1 号 房主');
    expect(champion).toHaveTextContent(getForeheadCard(rows[0]?.cardId ?? '').name);
    expect(champion).toHaveTextContent('累计惩罚 1 次');
    expect(within(result).queryByTestId(TESTIDS.foreheadChampion(1))).not.toBeInTheDocument();
    const unranked = within(result).getByTestId(TESTIDS.foreheadUnranked(2));
    expect(unranked).toHaveTextContent('认输');
    expect(result).toHaveTextContent('5 XP');
    expect(screen.queryByTestId(TESTIDS.foreheadStage)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /复盘/ })).toBeInTheDocument();
  });

  it('puts every tied player on the podium of a test game without rewards', async () => {
    const tied = tieForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby()));
    renderForeheadRoom(tied, 'host');
    const result = await screen.findByTestId(TESTIDS.foreheadResult);
    for (const seat of [0, 1, 2, 3]) {
      expect(within(result).getByTestId(TESTIDS.foreheadChampion(seat))).toHaveTextContent(
        '并列第 1',
      );
    }
    expect(result).toHaveTextContent('测试局，不计战绩和奖励');
    expect(result).not.toHaveTextContent('XP');
  });

  it('keeps a removed solver in the ranking and lets the host clear a seat afterwards', async () => {
    const user = userEvent.setup();
    const solvedThenRemoved = removeForeheadTestSeat(
      playForeheadTestMove(humanTable(1), 'solve'),
      1,
    );
    const answerId = getForeheadTestAnswer(solvedThenRemoved, 1);
    const ended = tieForeheadTestGame(solvedThenRemoved);
    const room = renderForeheadRoom(ended, 'host');
    const champion = await screen.findByTestId(TESTIDS.foreheadChampion(1));
    expect(champion).toHaveTextContent('2 号 小明');
    expect(champion).toHaveTextContent(getForeheadCard(answerId).name);

    await user.click(screen.getByTestId(TESTIDS.foreheadSeatedPlayers));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(2)));
    await user.click(await screen.findByTestId(TESTIDS.playerProfileKickButton));
    const question = await screen.findByRole('alertdialog', { name: '将3号「小林」移出座位？' });
    expect(question).toHaveTextContent('本局成绩、名次和奖励不变');
    await user.click(within(question).getByRole('button', { name: '移出座位' }));
    await waitFor(() =>
      expect(room.sent()).toEqual([
        {
          type: 'forehead.player.remove',
          gameSequence: 1,
          expectedPhase: 'ended',
          seat: 2,
          expectedUserId: 'u2',
        },
      ]),
    );
    expect(await screen.findByTestId(TESTIDS.foreheadChampion(2))).toBeInTheDocument();
  });

  it('offers the host no takeover once the game is over', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(
      endForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby())),
      'host',
    );
    await user.click(await screen.findByTestId(TESTIDS.foreheadSeatedPlayers));
    const roster = await screen.findByTestId(TESTIDS.roomStageRosterSheet);
    expect(within(roster).getByTestId(TESTIDS.roomStageProfileButton(2))).toBeInTheDocument();
    expect(within(roster).queryByRole('button', { name: /接管/ })).not.toBeInTheDocument();
  });

  it('says the record is catching up until the server holds the game that just ended', async () => {
    const user = userEvent.setup();
    const ended = endForeheadTestGame(humanTable());
    if (ended.phase.kind !== 'ended') throw new Error('expected an ended game');
    renderForeheadRoom(ended, 'host', { isRegistered: true });
    await user.click(await screen.findByTestId(TESTIDS.foreheadSeatedPlayers));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(0)));
    expect(await screen.findByText('战绩同步中')).toBeInTheDocument();
    expect(screen.queryByText('暂无猜猜我是谁战绩')).not.toBeInTheDocument();
    expect(screen.getByText('本游戏局数').previousElementSibling).toHaveTextContent('—');
    expect(server.paths).toEqual([
      '/api/games/forehead/users/host/stats?roomId=room-1&roundId=forehead%3Agame%3A1',
    ]);

    server.gamesPlayed = 1;
    server.isSettled = true;
    const deliver = server.deliver;
    if (deliver === undefined) throw new Error('expected the account inbox to subscribe');
    await act(() =>
      deliver(
        { userId: 'host', initialUser: null },
        [
          {
            eventId: 'first-settlement',
            message: {
              type: 'SETTLE_RESULT',
              eventId: 'first-settlement',
              gameType: 'forehead',
              settlementId: 'settlement-1',
              endedRevision: 5,
              xpEarned: 20,
              newXp: 20,
              newLevel: 0,
              previousLevel: 0,
              normalPacksEarned: 1,
              goldenPacksEarned: 0,
            },
          },
        ],
        new AbortController().signal,
      ),
    );
    expect((await screen.findByText('猜中局数')).parentElement).toHaveTextContent('1局');
    expect(screen.getByText('本游戏局数').previousElementSibling).toHaveTextContent(/^1$/);
    expect(screen.queryByText(/战绩同步中/)).not.toBeInTheDocument();
  });

  it.each([
    ['another player', true, 1],
    ['a guest, who has no record', false, 0],
  ])('claims no pending record for %s', async (_who, isRegistered, seat) => {
    const user = userEvent.setup();
    renderForeheadRoom(endForeheadTestGame(humanTable()), 'host', { isRegistered });
    await user.click(await screen.findByTestId(TESTIDS.foreheadSeatedPlayers));
    await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(seat)));
    expect(await screen.findByText('暂无猜猜我是谁战绩')).toBeInTheDocument();
  });

  it('opens the shared review of the frozen result', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(endForeheadTestGame(humanTable()), 'visitor');
    await user.click(await screen.findByRole('button', { name: /复盘/ }));
    const review = within(await screen.findByTestId(TESTIDS.roomReviewDialog));
    expect(await review.findByRole('heading', { name: '冠军' })).toBeVisible();
    const winner = review.getByTestId(TESTIDS.roomReviewRosterRow(0));
    expect(winner).toHaveTextContent('房主');
    expect(winner).toHaveTextContent('第 1 名');
  });
});

it('opens the rules in the room without leaving it', async () => {
  const user = userEvent.setup();
  renderForeheadRoom(humanTable(), 'u1');
  const menu = await openMenu(user);
  await user.click(within(menu).getByRole('button', { name: '玩法' }));
  expect(await screen.findByRole('dialog', { name: '猜猜我是谁玩法' })).toBeInTheDocument();
});
