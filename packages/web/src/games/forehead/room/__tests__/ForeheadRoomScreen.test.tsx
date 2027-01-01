/**
 * The room page around the stage: the lobby and its packs, the information bar, the menu, host
 * management, the announcements of solved seats, results and review.
 */
import {
  type ForeheadCommand,
  type ForeheadState,
  getForeheadCard,
} from '@game-judge/game-engine/games/forehead/public';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ZONE_CONFIRM_ARM_DELAY_MS } from '@/features/room/components/RoomActionZone';
import { getForeheadCardArt } from '@/games/forehead/model/cardArt';
import type { AccountInboxDeps } from '@/platform/inbox/AccountInbox';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  endForeheadTestGame,
  getForeheadTestAnswer,
  getForeheadTestMiss,
  playForeheadTestMove,
  removeForeheadTestSeat,
  setForeheadTestMarks,
  startForeheadTestGame,
  tieForeheadTestGame,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';
import { undeliveredRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';

import { type RenderedForeheadRoom, renderForeheadRoom } from './renderForeheadRoom';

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

/** How long a press on the news of a solved seat counts as one that was already under way. */
const NEWS_SETTLE_MS = 800;

type User = ReturnType<typeof userEvent.setup>;

/** Four humans, the host in seat 0; `seat` acts first. */
const humanTable = (seat = 0) => startForeheadTestGame(buildForeheadTestLobby({ humans: 4 }), seat);
const solve = (state: ForeheadState) => playForeheadTestMove(state, 'solve');

const nameOf = (state: ForeheadState, seat: number) =>
  getForeheadCard(getForeheadTestAnswer(state, seat)).name;

/** The turn that runs now, and the player who answers it. */
function actingTurn(state: ForeheadState) {
  if (state.phase.kind !== 'playing') throw new Error('expected a running game');
  const { turnSequence, order, cursor, players } = state.phase.match;
  const player = players.find((entry) => entry.seat === order[cursor]);
  if (player === undefined) throw new Error('expected an acting seat');
  const { seat, userId, answerId } = player;
  return { turn: { gameSequence: state.gameSequence, turnSequence, seat }, userId, answerId };
}

/** The acting seat asks, then names its own card, both on the device that plays it. */
async function solveTurn(room: RenderedForeheadRoom): Promise<void> {
  const { turn, userId, answerId } = actingTurn(room.authority());
  const send = (command: ForeheadCommand) =>
    userId === null ? room.other('host', command, turn.seat) : room.other(userId, command);
  await send({ type: 'forehead.turn.ask', ...turn, asked: true });
  await send({ type: 'forehead.turn.guess', ...turn, cardId: answerId });
}

async function controlTestSeat(user: User, seat: number) {
  const menu = await screen.findByTestId(TESTIDS.roomMenuButton);
  await user.click(menu);
  await user.click(await screen.findByTestId(TESTIDS.roomBotEntry));
  await user.click(await screen.findByTestId(TESTIDS.roomBotSelect(seat)));
  await waitFor(() => expect(menu).toHaveAccessibleName(`菜单，正在接管 ${seat + 1} 号位`));
}

async function openMenu(user: User) {
  await user.click(await screen.findByRole('button', { name: /^菜单/ }));
  return screen.findByRole('dialog', { name: '菜单' });
}

/** Opens a player's profile card from the roster, the only way to one during a game. */
async function openProfile(user: User, seat: number) {
  await user.click(await screen.findByRole('button', { name: /名单 \d/ }));
  await user.click(await screen.findByTestId(TESTIDS.roomStageProfileButton(seat)));
  return screen.findByTestId(TESTIDS.playerProfileCard);
}

/** Presses a key of the action zone, reads its question, and answers it once it takes presses. */
async function confirmInZone(user: User, name: string, question: { title: string; body: string }) {
  const zone = await screen.findByTestId(TESTIDS.roomActionZone);
  await user.click(within(zone).getByRole('button', { name }));
  expect(within(zone).getByRole('heading', { name: question.title })).toBeInTheDocument();
  expect(zone).toHaveTextContent(question.body);
  const confirm = within(zone).getByTestId(TESTIDS.roomActionZoneConfirm);
  await waitFor(() => expect(confirm).toHaveAttribute('data-armed', 'true'));
  await user.click(confirm);
}

beforeEach(() => {
  localStorage.clear();
  server.gamesPlayed = 0;
  server.isSettled = false;
  server.paths.length = 0;
  server.deliver = undefined;
});

describe('lobby', () => {
  const pack = (name: string) => screen.getByRole('checkbox', { name });
  const packCount = () =>
    within(screen.getByTestId(TESTIDS.roomGameSummary)).getByRole('definition');

  it('gives the host every pack to tick right in the summary card', async () => {
    renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const packs = await screen.findAllByRole('checkbox');
    expect(packs.map((box) => box.getAttribute('aria-label'))).toEqual([
      '动物',
      '日常物件',
      '职业',
    ]);
    for (const box of packs) expect(box).toHaveAccessibleDescription('36 张');
    const artwork = packs.map((box) => box.closest('label')?.querySelector('img'));
    expect(artwork[0]).toHaveAttribute('src', expect.stringMatching(/A28/));
    expect(artwork[1]).toHaveAttribute('src', expect.stringMatching(/I01/));
    expect(artwork[2]).toHaveAttribute('src', expect.stringMatching(/J02/));
    expect(pack('动物')).toBeChecked();
    expect(pack('日常物件')).not.toBeChecked();
    expect(pack('职业')).not.toBeChecked();
    expect(packCount()).toHaveTextContent('共 36 张');
    expect(screen.queryByTestId(TESTIDS.foreheadTestNotice)).not.toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.foreheadNoSolverNotice)).not.toBeInTheDocument();
  });

  it('names a table with test seats and shows the combined pack count', async () => {
    renderForeheadRoom(buildForeheadTestLobby({ themes: ['animals', 'jobs'] }), 'host');
    await screen.findAllByRole('checkbox');
    expect(packCount()).toHaveTextContent('共 72 张');
    expect(await screen.findByTestId(TESTIDS.foreheadTestNotice)).toHaveTextContent(
      '测试局，不计战绩和奖励',
    );
  });

  it('sends a tick to the room at once and shows it before the room answers', async () => {
    const user = userEvent.setup();
    const lobby = buildForeheadTestLobby({ humans: 4 });
    const room = renderForeheadRoom(lobby, 'host');
    await screen.findAllByRole('checkbox');
    const arrive = room.holdNext();
    await user.click(pack('职业'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(room.sent()).toEqual([
      {
        type: 'forehead.config.update',
        gameSequence: 0,
        expectedPhase: 'lobby',
        config: { ...lobby.config, themes: ['animals', 'jobs'] },
      },
    ]);
    expect(room.authority().config.themes).toEqual(['animals']);
    expect(pack('动物')).toBeChecked();
    expect(pack('职业')).toBeChecked();

    await arrive();
    expect(room.authority().config.themes).toEqual(['animals', 'jobs']);
    expect(pack('职业')).toBeChecked();
    expect(pack('职业')).toBeEnabled();
    expect(packCount()).toHaveTextContent('共 72 张');

    await user.click(pack('动物'));
    await waitFor(() => expect(room.authority().config.themes).toEqual(['jobs']));
    expect(pack('动物')).not.toBeChecked();
  });

  it('goes back to the room’s packs when a tick does not arrive', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    await screen.findAllByRole('checkbox');
    room.dispatch.mockResolvedValueOnce(undeliveredRoomCommand());
    await user.click(pack('职业'));
    expect(await screen.findByText('更换词库失败')).toBeInTheDocument();
    expect(pack('职业')).not.toBeChecked();
    expect(pack('动物')).toBeChecked();
    expect(pack('职业')).toBeEnabled();
  });

  it('keeps the last pack ticked and says why', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    await screen.findAllByRole('checkbox');
    await user.click(pack('动物'));
    expect(await screen.findByText('至少选一个词库')).toBeInTheDocument();
    expect(pack('动物')).toBeChecked();
    expect(room.sent()).toEqual([]);
  });

  it('shows a player who is not the host the packs to read, and the host’s changes', async () => {
    const lobby = buildForeheadTestLobby({ humans: 4 });
    const room = renderForeheadRoom(lobby, 'u1');
    const packs = () =>
      within(screen.getByTestId(TESTIDS.foreheadThemes))
        .getAllByRole('listitem')
        .map((item) => item.textContent);
    await screen.findByTestId(TESTIDS.foreheadThemes);
    expect(packs()).toEqual(['动物36 张']);
    await room.other('host', {
      type: 'forehead.config.update',
      gameSequence: 0,
      expectedPhase: 'lobby',
      config: { ...lobby.config, themes: ['animals', 'jobs'] },
    });
    expect(packs()).toEqual(['动物36 张', '职业36 张']);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '开始游戏' })).not.toBeInTheDocument();
  });

  it('starts the game with the ticked packs after a question that names them', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(
      buildForeheadTestLobby({ humans: 4, themes: ['animals', 'jobs'] }),
      'host',
    );
    await confirmInZone(user, '开始游戏', {
      title: '开始游戏？',
      body: '词库：动物、职业，共 72 张',
    });
    expect(await screen.findByTestId(TESTIDS.foreheadStage)).toBeInTheDocument();
    expect(room.sent()).toEqual([
      {
        type: 'forehead.game.begin',
        gameSequence: 0,
        expectedPhase: 'lobby',
        expectedThemes: ['animals', 'jobs'],
      },
    ]);

    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('button', { name: '本局配置' }));
    expect(await screen.findByTestId(TESTIDS.foreheadThemes)).toHaveTextContent(
      '动物36 张职业36 张',
    );
  });

  it('asks again when another device changes the packs during the start confirmation', async () => {
    const user = userEvent.setup();
    const lobby = buildForeheadTestLobby({ humans: 4 });
    const room = renderForeheadRoom(lobby, 'host');
    await user.click(await screen.findByRole('button', { name: '开始游戏' }));
    expect(screen.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent('词库：动物，共 36 张');

    await room.other('host', {
      type: 'forehead.config.update',
      gameSequence: lobby.gameSequence,
      expectedPhase: 'lobby',
      config: { ...lobby.config, themes: ['jobs'] },
    });
    expect(screen.queryByRole('heading', { name: '开始游戏？' })).not.toBeInTheDocument();
    expect(room.sent()).toEqual([]);

    await confirmInZone(user, '开始游戏', {
      title: '开始游戏？',
      body: '词库：职业，共 36 张',
    });
    expect(room.sent()).toEqual([
      {
        type: 'forehead.game.begin',
        gameSequence: lobby.gameSequence,
        expectedPhase: 'lobby',
        expectedThemes: ['jobs'],
      },
    ]);
  });

  it('holds the start until every seat is taken, and takes its question back', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(buildForeheadTestLobby({ humans: 4 }), 'host');
    const start = () => screen.getByRole('button', { name: '开始游戏' });
    await user.click(await screen.findByRole('button', { name: '开始游戏' }));
    expect(screen.getByRole('heading', { name: '开始游戏？' })).toBeInTheDocument();

    await room.other('u3', { type: 'room.seat.leave' });
    expect(screen.queryByRole('heading', { name: '开始游戏？' })).not.toBeInTheDocument();
    expect(start()).toHaveAttribute('aria-disabled', 'true');
    expect(start()).toHaveAccessibleDescription('座位尚未坐满（还差 1 人）');
    await user.click(start());
    expect(await screen.findByText('暂不可操作')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '开始游戏？' })).not.toBeInTheDocument();

    await room.other('u3', {
      type: 'room.seat.take',
      seat: 3,
      profile: { displayName: '小雨' },
    });
    expect(start()).not.toHaveAttribute('aria-disabled');
    await user.click(start());
    expect(screen.getByRole('heading', { name: '开始游戏？' })).toBeInTheDocument();
    expect(room.sent()).toEqual([]);
  });

  it('names a table with test seats', async () => {
    renderForeheadRoom(buildForeheadTestLobby(), 'u1');
    expect(await screen.findByTestId(TESTIDS.foreheadTestNotice)).toHaveTextContent(
      '测试局，不计战绩和奖励',
    );
  });

  it('says why a game that nobody solved is over', async () => {
    // Only a host who does not play can remove everyone.
    const table = startForeheadTestGame(buildForeheadTestLobby({ humans: 0 }));
    renderForeheadRoom(voidForeheadTestGame(table), 'host');
    expect(await screen.findByTestId(TESTIDS.foreheadNoSolverNotice)).toHaveTextContent(
      '本局无人猜中，已结束，不计战绩',
    );
  });
});

describe('the information bar', () => {
  /** Lap 2, the host's turn again: the host missed, 小明 solved, 小林 and 小雨 passed. */
  function secondLap() {
    const missed = playForeheadTestMove(humanTable(), 'miss');
    return playForeheadTestMove(playForeheadTestMove(solve(missed), 'pass'), 'pass');
  }
  const chip = (key: string) => screen.getByTestId(TESTIDS.roomStageChip(key));
  const hasChip = (key: string) => screen.queryByTestId(TESTIDS.roomStageChip(key)) !== null;

  it('tells a player who guesses the lap, the turn, their own counts and who has solved', async () => {
    renderForeheadRoom(secondLap(), 'host');
    await screen.findByTestId(TESTIDS.roomStageHud);
    expect(chip('lap')).toHaveTextContent('第 2 圈');
    expect(chip('turn')).toHaveTextContent('轮到你');
    // One question and one wrong guess; the wrong card is locked.
    expect(chip('penalty')).toHaveTextContent('我的罚签 2');
    expect(chip('selectable')).toHaveTextContent('可选 23/24');
    expect(chip('solved')).toHaveTextContent('已猜中 1/4');
  });

  it('counts a card the player crosses out as no longer to choose', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    renderForeheadRoom(state, 'host');
    await user.click(
      await screen.findByTestId(TESTIDS.foreheadCard(getForeheadTestMiss(state, 0))),
    );
    expect(chip('selectable')).toHaveTextContent('可选 23/24');
    expect(chip('penalty')).toHaveTextContent('我的罚签 0');
    expect(chip('solved')).toHaveTextContent('已猜中 0/4');
  });

  it('keeps the penalty of a solved player, who has nothing left to choose', async () => {
    renderForeheadRoom(secondLap(), 'u1');
    await screen.findByTestId(TESTIDS.roomStageHud);
    expect(chip('turn')).toHaveTextContent('轮到 1 号房主');
    expect(chip('penalty')).toHaveTextContent('我的罚签 1');
    expect(hasChip('selectable')).toBe(false);
    expect(chip('solved')).toHaveTextContent('已猜中 1/4');
  });

  it('counts for the test seat the host acts for', async () => {
    const user = userEvent.setup();
    const table = startForeheadTestGame(buildForeheadTestLobby(), 2);
    renderForeheadRoom(playForeheadTestMove(table, 'miss'), 'host');
    await controlTestSeat(user, 2);
    await waitFor(() => expect(chip('penalty')).toHaveTextContent('3 号的罚签 2'));
    // The host may not see its own card, so a test seat's panel holds one card more.
    expect(chip('selectable')).toHaveTextContent('可选 24/25');
    expect(chip('turn')).toHaveTextContent('轮到 机器人4号');
  });

  it('gives a spectator the table’s progress and no counts of their own', async () => {
    renderForeheadRoom(secondLap(), 'visitor');
    await screen.findByTestId(TESTIDS.roomStageHud);
    expect(chip('lap')).toHaveTextContent('第 2 圈');
    expect(chip('turn')).toHaveTextContent('轮到 1 号房主');
    expect(chip('solved')).toHaveTextContent('已猜中 1/4');
    expect(hasChip('penalty')).toBe(false);
    expect(hasChip('selectable')).toBe(false);
  });
});

describe('「恢复全部排除」 in the room menu', () => {
  const restore = (menu: HTMLElement) =>
    within(menu).queryByRole('button', { name: '恢复全部排除' });

  it('waits for a crossed-out card, then asks before it brings them all back', async () => {
    const user = userEvent.setup();
    const state = humanTable();
    const markedId = getForeheadTestMiss(state, 0);
    const room = renderForeheadRoom(state, 'host');
    const pressRestore = async () => {
      const entry = restore(await openMenu(user));
      if (entry === null) throw new Error('expected the restore entry');
      await user.click(entry);
      return entry;
    };
    const blocked = await pressRestore();
    expect(blocked).toHaveAttribute('aria-disabled', 'true');
    expect(blocked).toHaveAccessibleDescription('没有手动排除的牌');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const card = screen.getByTestId(TESTIDS.foreheadCard(markedId));
    const { name } = getForeheadCard(markedId);
    await user.click(card);
    expect(card).toHaveAccessibleName(`${name}，已排除，点按恢复`);

    await pressRestore();
    const question = await screen.findByRole('alertdialog', { name: '恢复全部排除？' });
    expect(question).toHaveTextContent('手动排除的 1 张牌回到可选；猜错的牌不变。');
    await user.click(within(question).getByRole('button', { name: '恢复' }));
    await waitFor(() => expect(card).toHaveAccessibleName(`${name}，点按排除`));
    const marks = {
      type: 'forehead.marks.set',
      gameSequence: 1,
      expectedPhase: 'playing',
      seat: 0,
    };
    expect(room.sent()).toEqual([
      { ...marks, excludedIds: [markedId] },
      { ...marks, excludedIds: [] },
    ]);
  });

  it.each([
    ['a solved player', 'u1'],
    ['a spectator', 'visitor'],
  ])('is not there for %s', async (_viewer, viewer) => {
    const user = userEvent.setup();
    const state = humanTable(1);
    // Crossed out before solving: the marks stay on screen, only to read.
    const marked = setForeheadTestMarks(state, 1, [getForeheadTestMiss(state, 1)]);
    renderForeheadRoom(solve(marked), viewer);
    const menu = await openMenu(user);
    expect(within(menu).getByRole('button', { name: '玩法' })).toBeInTheDocument();
    expect(restore(menu)).toBeNull();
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
    expect(question).toHaveTextContent('保留本回合已记的罚签，下圈仍可行动。');
    await user.click(within(question).getByRole('button', { name: '跳过' }));
    await waitFor(() =>
      expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('轮到 4 号小雨'),
    );
    expect(room.sent()).toEqual([{ type: 'forehead.turn.skip', ...actingTurn(state).turn }]);
  });

  it('keeps the skip question through the turn’s two steps and withdraws it with the turn', async () => {
    const user = userEvent.setup();
    const state = humanTable(2);
    const { turn } = actingTurn(state);
    const room = renderForeheadRoom(state, 'host');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('button', { name: '跳过本回合' }));
    const question = await screen.findByRole('alertdialog', { name: '跳过 3 号本回合？' });
    await room.other('u2', { type: 'forehead.turn.ask', ...turn, asked: true });
    expect(question).toBeInTheDocument();
    await room.other('u2', { type: 'forehead.turn.pass', ...turn });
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
    expect(await screen.findByRole('checkbox', { name: '动物' })).toBeChecked();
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
    await openProfile(user, 2);
    await user.click(screen.getByTestId(TESTIDS.playerProfileKickButton));
    const question = await screen.findByRole('alertdialog', { name: '将3号「小林」移出座位？' });
    expect(question).toHaveTextContent('转为旁观，本局不能再入座，也不参加排名');
    await user.click(within(question).getByRole('button', { name: '移出座位' }));
    expect(await screen.findByRole('button', { name: /名单 3/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.playerProfileCard)).not.toBeInTheDocument(),
    );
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
    const room = renderForeheadRoom(humanTable(2), 'host');
    await openProfile(user, 2);
    await user.click(screen.getByTestId(TESTIDS.playerProfileKickButton));
    expect(
      await screen.findByRole('alertdialog', { name: '将3号「小林」移出座位？' }),
    ).toHaveTextContent('也不参加排名');
    // The player solves while the host is still reading.
    await solveTurn(room);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(room.sent()).toEqual([]);

    // The news of it stands over the profile card, which is still there once it is closed.
    await screen.findByRole('dialog', { name: '3 号小林 猜中了！' });
    await act(() => new Promise((resolve) => setTimeout(resolve, NEWS_SETTLE_MS + 50)));
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.foreheadSolvedDialog)).not.toBeInTheDocument(),
    );
    await user.click(screen.getByTestId(TESTIDS.playerProfileKickButton));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('已猜中的成绩和名次保留');
  });

  it('gives up control of a test seat it removes, and goes on to the result', async () => {
    const user = userEvent.setup();
    // 3 号, a test seat, is the last one still guessing.
    const last = solve(solve(solve(startForeheadTestGame(buildForeheadTestLobby(), 3))));
    const room = renderForeheadRoom(last, 'host');
    await controlTestSeat(user, 2);
    await openProfile(user, 2);
    await user.click(screen.getByTestId(TESTIDS.playerProfileKickButton));
    const question = await screen.findByRole('alertdialog', {
      name: '将3号「机器人3号」移出座位？',
    });
    await user.click(within(question).getByRole('button', { name: '移出座位' }));
    expect(await screen.findByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName('菜单');
    expect(screen.getByTestId(TESTIDS.foreheadUnranked(2))).toHaveTextContent('退出');
    expect(room.sent().map((command) => command.type)).toEqual(['forehead.player.remove']);
  });

  it('offers a player no removal on the profile card', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(humanTable(), 'u1');
    const card = await openProfile(user, 2);
    expect(card).toHaveTextContent('小林');
    expect(screen.queryByTestId(TESTIDS.playerProfileKickButton)).not.toBeInTheDocument();
  });
});

describe('the news of a solved seat', () => {
  /** How long the news of someone else's guess stays on screen. */
  const NOTICE_MS = 3600;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const elapse = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  /** The clock moves only when told to; the page is ready once its first promises settle. */
  async function openRoom(state: ForeheadState, viewer: string) {
    const room = renderForeheadRoom(state, viewer);
    await elapse(0);
    const testId = state.phase.kind === 'ended' ? TESTIDS.foreheadResult : TESTIDS.foreheadStage;
    expect(screen.getByTestId(testId)).toBeInTheDocument();
    return room;
  }

  /** A closed dialog leaves the page over the next frames, which the clock has to play first. */
  async function hasNews(): Promise<boolean> {
    await elapse(50);
    return screen.queryByTestId(TESTIDS.foreheadSolvedDialog) !== null;
  }

  /** Checks the news on screen: its title, the identity it gives (null: none) and what follows. */
  function expectNews(news: { title: string; identity: string | null; rest: string }) {
    const dialog = screen.getByTestId(TESTIDS.foreheadSolvedDialog);
    expect(dialog).toHaveAccessibleName(news.title);
    expect(dialog).toHaveAccessibleDescription(news.identity ?? '');
    expect(dialog).toHaveTextContent(news.rest);
    return dialog;
  }

  /** The card pictures in the news. */
  const cardPictures = (dialog: HTMLElement) =>
    [...dialog.querySelectorAll('img')].map((picture) => picture.getAttribute('src'));

  it('celebrates the viewer’s own guess until they close it', async () => {
    const state = answerForeheadTestAsk(humanTable(), true);
    const answerId = getForeheadTestAnswer(state, 0);
    await openRoom(state, 'host');
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadPick));
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadCard(answerId)));
    expect(await hasNews()).toBe(false);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadGuess));
    await elapse(0);

    const news = {
      title: '猜中了！',
      identity: `你就是${nameOf(state, 0)}`,
      rest: '还有 3 人在猜，名次等结束揭晓',
    };
    const dialog = expectNews(news);
    expect(cardPictures(dialog)).toEqual([getForeheadCardArt(answerId)]);
    // Asked once; a right guess adds nothing.
    expect(dialog).toHaveTextContent('累计惩罚 1 次');
    await elapse(NOTICE_MS * 2);
    expect(await hasNews()).toBe(true);
    expectNews(news);

    fireEvent.click(screen.getByRole('button', { name: '继续帮大家回答' }));
    expect(await hasNews()).toBe(false);
    expect(screen.getByRole('heading', { name: '你猜中了，继续帮大家回答' })).toBeInTheDocument();
  });

  it.each([
    ['a player still guessing', 'host'],
    ['a player who solved earlier', 'u1'],
  ])('tells %s who solved and as whom, and closes itself', async (_viewer, viewer) => {
    const state = solve(humanTable(1));
    const room = await openRoom(state, viewer);
    await solveTurn(room);
    const dialog = expectNews({
      title: '3 号小林 猜中了！',
      identity: `身份是${nameOf(state, 2)}`,
      rest: '还有 2 人在猜，加油',
    });
    expect(cardPictures(dialog)).toEqual([getForeheadCardArt(getForeheadTestAnswer(state, 2))]);
    expect(within(dialog).queryByRole('button')).not.toBeInTheDocument();
    await elapse(NOTICE_MS - 100);
    expect(await hasNews()).toBe(true);
    await elapse(50);
    expect(await hasNews()).toBe(false);
  });

  it('tells a spectator who solved, but no card', async () => {
    const state = humanTable(1);
    const room = await openRoom(state, 'visitor');
    await solveTurn(room);
    const dialog = expectNews({
      title: '2 号小明 猜中了！',
      identity: null,
      rest: '还有 3 人在猜，加油',
    });
    expect(cardPictures(dialog)).toEqual([]);
    expect(dialog).not.toHaveTextContent('身份');
    await elapse(NOTICE_MS);
    expect(await hasNews()).toBe(false);
  });

  it('never gives a player who still guesses their own card', async () => {
    const state = humanTable(1);
    const room = await openRoom(state, 'host');
    for (const seat of [1, 2, 3]) {
      await solveTurn(room);
      const dialog = screen.getByTestId(TESTIDS.foreheadSolvedDialog);
      expect(cardPictures(dialog)).not.toContain(
        getForeheadCardArt(getForeheadTestAnswer(state, 0)),
      );
      // A card's name may hold another's (熊猫, 猫): the solved seat's own is taken out first.
      const said = dialog.textContent.replace(nameOf(state, seat), '');
      expect(said).not.toContain(nameOf(state, 0));
      await elapse(NOTICE_MS);
      expect(await hasNews()).toBe(false);
    }
  });

  it('closes early when the viewer dismisses it, but not to a press already under way', async () => {
    const room = await openRoom(humanTable(1), 'host');
    await solveTurn(room);
    const dismiss = async () => {
      fireEvent.keyDown(screen.getByTestId(TESTIDS.foreheadSolvedDialog), { key: 'Escape' });
      await elapse(0);
    };
    await elapse(NEWS_SETTLE_MS - 100);
    await dismiss();
    expect(await hasNews()).toBe(true);
    await elapse(100);
    await dismiss();
    expect(await hasNews()).toBe(false);
  });

  // 2 号's right guess opens 3 号's turn, whose keys lie under the news of it.
  it.each([
    ['closes itself', () => elapse(NOTICE_MS)],
    [
      'is dismissed',
      async () => {
        await elapse(NEWS_SETTLE_MS);
        fireEvent.keyDown(screen.getByTestId(TESTIDS.foreheadSolvedDialog), { key: 'Escape' });
        await elapse(0);
      },
    ],
  ])('holds the next player’s keys for a moment after it %s', async (_how, close) => {
    const room = await openRoom(humanTable(1), 'u2');
    await solveTurn(room);
    expect(await hasNews()).toBe(true);
    await close();
    expect(await hasNews()).toBe(false);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadAsked));
    await elapse(0);
    expect(room.sent()).toEqual([]);
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadAsked));
    await elapse(0);
    expect(room.sent()).toMatchObject([{ type: 'forehead.turn.ask', seat: 2, asked: true }]);
  });

  it.each([
    ['我问完了', TESTIDS.foreheadAsked, 'forehead.turn.ask'],
    ['确认猜', TESTIDS.foreheadGuess, 'forehead.turn.guess'],
  ])('holds 「%s」 again after 看身份 was opened over it', async (_name, key, type) => {
    const state = humanTable(0);
    const isGuessing = key === TESTIDS.foreheadGuess;
    const room = await openRoom(isGuessing ? answerForeheadTestAsk(state, true) : state, 'host');
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    if (isGuessing) {
      fireEvent.click(screen.getByTestId(TESTIDS.foreheadPick));
      fireEvent.click(screen.getByTestId(TESTIDS.foreheadCard(getForeheadTestAnswer(state, 0))));
    }
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadShowIdentities));
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    fireEvent.keyDown(screen.getByTestId(TESTIDS.foreheadIdentitiesSheet), { key: 'Escape' });
    await elapse(0);
    fireEvent.click(screen.getByTestId(key));
    await elapse(0);
    expect(room.sent()).toEqual([]);
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    fireEvent.click(screen.getByTestId(key));
    await elapse(0);
    expect(room.sent()).toMatchObject([{ type, seat: 0 }]);
  });

  it('holds them as well when the turn began under an open 看身份', async () => {
    const room = await openRoom(humanTable(1), 'u2');
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadShowIdentities));
    await elapse(0);
    const sheet = screen.getByTestId(TESTIDS.foreheadIdentitiesSheet);
    const { turn } = actingTurn(room.authority());
    await room.other('u1', { type: 'forehead.turn.ask', ...turn, asked: false });
    await room.other('u1', { type: 'forehead.turn.pass', ...turn });
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS * 2);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    await elapse(0);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadAsked));
    await elapse(0);
    expect(room.sent()).toEqual([]);
    await elapse(ZONE_CONFIRM_ARM_DELAY_MS);
    fireEvent.click(screen.getByTestId(TESTIDS.foreheadAsked));
    await elapse(0);
    expect(room.sent()).toMatchObject([{ type: 'forehead.turn.ask', seat: 2, asked: true }]);
  });

  it('keeps the celebration through a second press of the key that guessed', async () => {
    const state = humanTable(0);
    const room = await openRoom(state, 'host');
    await solveTurn(room);
    const close = screen.getByRole('button', { name: '继续帮大家回答' });
    expect(close).toHaveAttribute('data-armed', 'false');
    fireEvent.click(close);
    expect(await hasNews()).toBe(true);
    await elapse(NEWS_SETTLE_MS);
    expect(close).toHaveAttribute('data-armed', 'true');
    fireEvent.click(close);
    expect(await hasNews()).toBe(false);
  });

  it('names a test seat once, by its own name', async () => {
    const state = startForeheadTestGame(buildForeheadTestLobby(), 2);
    const room = await openRoom(state, 'host');
    await solveTurn(room);
    expectNews({
      title: '机器人3号 猜中了！',
      identity: `身份是${nameOf(state, 2)}`,
      rest: '还有 3 人在猜，加油',
    });
  });

  it('leaves the lobby and the next game clear of a celebration nobody closed', async () => {
    const room = await openRoom(humanTable(0), 'host');
    await solveTurn(room);
    expect(await hasNews()).toBe(true);
    const { gameSequence } = room.authority();
    await room.other('host', {
      type: 'forehead.game.restart',
      gameSequence,
      expectedPhase: 'playing',
    });
    expect(await hasNews()).toBe(false);
    await room.other('host', {
      type: 'forehead.game.begin',
      gameSequence,
      expectedPhase: 'lobby',
      expectedThemes: room.authority().config.themes,
    });
    expect(await hasNews()).toBe(false);
    expect(screen.getByTestId(TESTIDS.foreheadStage)).toBeInTheDocument();
  });

  it.each([
    ['the solver, back in the room', 'u1', () => solve(humanTable(1))],
    ['another player', 'host', () => solve(humanTable(1))],
    ['anyone who opens the results', 'u1', () => tieForeheadTestGame(humanTable(1))],
  ])('has nothing to tell %s about earlier guesses', async (_viewer, viewer, build) => {
    await openRoom(build(), viewer);
    expect(await hasNews()).toBe(false);
  });

  it('tells of two guesses that arrive together one after the other', async () => {
    const state = humanTable(1);
    const room = await openRoom(state, 'host');
    // The connection is down for both, so they reach the page in one snapshot.
    room.drop();
    await solveTurn(room);
    await solveTurn(room);
    room.reconnect();
    expectNews({
      title: '2 号小明 猜中了！',
      identity: `身份是${nameOf(state, 1)}`,
      rest: '还有 2 人在猜，加油',
    });
    await elapse(NOTICE_MS);
    expectNews({
      title: '3 号小林 猜中了！',
      identity: `身份是${nameOf(state, 2)}`,
      rest: '还有 2 人在猜，加油',
    });
    await elapse(NOTICE_MS);
    expect(await hasNews()).toBe(false);
  });

  describe('of the last guess, over the results', () => {
    /** Only the host still guesses. */
    const lastTurn = () => solve(solve(solve(humanTable(1))));

    it('sends the solver on to the ranking', async () => {
      const state = lastTurn();
      const room = await openRoom(state, 'host');
      await solveTurn(room);
      expect(screen.getByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
      expectNews({
        title: '猜中了！',
        identity: `你就是${nameOf(state, 0)}`,
        rest: '大家都猜完了，去看排名吧',
      });
      await elapse(NOTICE_MS * 2);
      fireEvent.click(screen.getByRole('button', { name: '看排名' }));
      expect(await hasNews()).toBe(false);
      expect(screen.getByRole('heading', { name: '最终排名' })).toBeInTheDocument();
    });

    it('tells everyone else that the game is over', async () => {
      const state = lastTurn();
      const room = await openRoom(state, 'u1');
      await solveTurn(room);
      expect(screen.getByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
      expectNews({
        title: '1 号房主 猜中了！',
        identity: `身份是${nameOf(state, 0)}`,
        rest: '大家都猜完了，本局结束',
      });
      await elapse(NOTICE_MS);
      expect(await hasNews()).toBe(false);
      expect(screen.getByRole('heading', { name: '最终排名' })).toBeInTheDocument();
    });
  });
});

describe('results', () => {
  it('lists the champion, the ranks and the seat without one', async () => {
    const ended = endForeheadTestGame(humanTable());
    if (ended.phase.kind !== 'ended') throw new Error('expected an ended game');
    const { rows } = ended.phase.result;
    const cardName = (seat: number) =>
      getForeheadCard(rows.find((row) => row.seat === seat)?.cardId ?? '').name;
    renderForeheadRoom(ended, 'u1');
    const result = await screen.findByTestId(TESTIDS.foreheadResult);

    const standings = within(within(result).getByRole('list', { name: '最终排名' }));
    expect(standings.getAllByRole('listitem')).toHaveLength(4);
    const champion = standings.getByTestId(TESTIDS.foreheadChampion(0));
    expect(champion).toHaveTextContent('1 号 房主');
    expect(champion).toHaveTextContent(cardName(0));
    expect(champion).toHaveTextContent('1 枚罚签');

    const ranking = within(result)
      .getAllByTestId(TESTIDS.roomRankingRow)
      .map((row) => within(row));
    const ranks = [
      ['第 1 名', '房主', cardName(0), '提问 1 · 猜错 0', '1 枚罚签'],
      ['第 2 名', '小明', cardName(1), '提问 3 · 猜错 0', '3 枚罚签'],
      ['第 2 名', '小雨', cardName(3), '提问 2 · 猜错 1', '3 枚罚签'],
    ] as const;
    expect(ranking).toHaveLength(ranks.length);
    for (const [index, [rank, name, card, cost, value]] of ranks.entries()) {
      const row = ranking[index];
      expect(row?.getByRole('img', { name: rank })).toBeInTheDocument();
      for (const text of [name, card, cost]) expect(row?.getByText(text)).toBeInTheDocument();
      expect(standings.getAllByRole('listitem')[index]).toHaveTextContent(value);
    }

    const unranked = within(result).getByTestId(TESTIDS.foreheadUnranked(2));
    expect(unranked).toHaveTextContent('3 号 小林');
    expect(unranked).toHaveTextContent(cardName(2));
    expect(within(unranked).getByText('退出')).toBeInTheDocument();
    expect(result).toHaveTextContent('在本局猜过牌的注册玩家获得 5 XP');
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

  it('keeps a solver the host removed in the ranking', async () => {
    const removed = removeForeheadTestSeat(solve(humanTable(1)), 1);
    renderForeheadRoom(tieForeheadTestGame(removed), 'host');
    const champion = await screen.findByTestId(TESTIDS.foreheadChampion(1));
    expect(champion).toHaveTextContent('2 号 小明');
    expect(champion).toHaveTextContent(nameOf(removed, 1));
    const row = screen
      .getAllByTestId(TESTIDS.roomRankingRow)
      .find((entry) => within(entry).queryByText('小明') !== null);
    expect(row).toHaveTextContent('已退出');
  });

  it('goes back to the lobby from the host’s action zone', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(endForeheadTestGame(humanTable()), 'host');
    await confirmInZone(user, '重新开始', {
      title: '重新开始？',
      body: '已结算的战绩和奖励保留',
    });
    expect(await screen.findByRole('checkbox', { name: '动物' })).toBeChecked();
    expect(room.sent()).toEqual([
      { type: 'forehead.game.restart', gameSequence: 1, expectedPhase: 'ended' },
    ]);
  });

  it('offers no list of seated players', async () => {
    renderForeheadRoom(endForeheadTestGame(humanTable()), 'host');
    await screen.findByTestId(TESTIDS.foreheadResult);
    expect(screen.queryByRole('button', { name: /在座玩家|名单/ })).not.toBeInTheDocument();
  });

  /** 小明 alone still guesses; the host has solved. */
  const lastGuess = () => solve(solve(solve(humanTable(2))));

  it('takes the removal off a profile card that was open as the game ended', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(lastGuess(), 'host');
    const card = await openProfile(user, 2);
    expect(within(card).getByTestId(TESTIDS.playerProfileKickButton)).toBeInTheDocument();
    await solveTurn(room);
    expect(await screen.findByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
    expect(card).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.playerProfileKickButton)).not.toBeInTheDocument();
  });

  it('says the record is catching up until the server holds the game that just ended', async () => {
    const user = userEvent.setup();
    const room = renderForeheadRoom(lastGuess(), 'host', { isRegistered: true });
    await openProfile(user, 0);
    expect(await screen.findByText('暂无猜猜我是谁战绩')).toBeInTheDocument();
    await solveTurn(room);
    expect(await screen.findByText('战绩同步中')).toBeInTheDocument();
    expect(screen.queryByText('暂无猜猜我是谁战绩')).not.toBeInTheDocument();
    expect(screen.getByText('本游戏局数').previousElementSibling).toHaveTextContent('—');
    expect(server.paths.at(-1)).toBe(
      '/api/games/forehead/users/host/stats?roomId=room-1&roundId=forehead%3Agame%3A1',
    );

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
    const room = renderForeheadRoom(lastGuess(), 'host', { isRegistered });
    await openProfile(user, seat);
    await solveTurn(room);
    expect(await screen.findByTestId(TESTIDS.foreheadResult)).toBeInTheDocument();
    expect(await screen.findByText('暂无猜猜我是谁战绩')).toBeInTheDocument();
    expect(server.paths.filter((path) => path.includes('roundId'))).toEqual([]);
  });

  it('opens the shared review of the frozen result', async () => {
    const user = userEvent.setup();
    renderForeheadRoom(endForeheadTestGame(humanTable()), 'visitor');
    await user.click(await screen.findByRole('button', { name: /复盘/ }));
    const review = within(await screen.findByTestId(TESTIDS.roomReviewDialog));
    expect(await review.findByRole('list', { name: '最终排名' })).toBeVisible();
    const [winner] = review.getAllByTestId(TESTIDS.roomRankingRow);
    if (!winner) throw new Error('Missing first ranked player');
    expect(winner).toHaveTextContent('房主');
    expect(within(winner).getByRole('img', { name: '第 1 名' })).toBeVisible();
  });
});

it('opens the rules in the room without leaving it', async () => {
  const user = userEvent.setup();
  renderForeheadRoom(humanTable(), 'u1');
  const menu = await openMenu(user);
  await user.click(within(menu).getByRole('button', { name: '玩法' }));
  expect(await screen.findByRole('dialog', { name: '猜猜我是谁玩法' })).toBeInTheDocument();
});
