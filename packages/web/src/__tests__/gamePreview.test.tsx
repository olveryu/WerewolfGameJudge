import { secrethitlerEngine } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getStoryRelayTaskForSeat,
  storyRelayEngine,
} from '@game-judge/game-engine/games/storyrelay/public';
import {
  projectToolboxStateForUser,
  toolboxEngine,
} from '@game-judge/game-engine/games/toolbox/public';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import ballotArt from '@/assets/journal/ballot.webp';
import flagArt from '@/assets/journal/flag.svg';
import { roomMenuSection } from '@/test-utils/roomMenu';
import { pickSelectOption, pickSelectValue } from '@/test-utils/select';

import { createPreviewRoomLink, createPreviewServices } from '../../preview/offlineServices';
import { PreviewApp, PreviewScreen, readPreviewScreenParameters } from '../../preview/PreviewApp';
import { getPreviewGame, previewGames } from '../../preview/previewGames';
import { createSession } from '../../preview/session';
import { buildScenario, toolboxPreviewRoom } from '../../preview/toolboxPreview';
import { AuthProvider, useAuthContext } from '../contexts/AuthContext';
import { ServiceProvider } from '../contexts/ServiceContext';
import * as accountApi from '../features/account/services/accountApi';
import { LinkRoomAccountCapability } from '../features/room/link/LinkRoomAccountCapability';
import type { ToolboxRoomSession } from '../games/toolbox/model/ToolboxRoomSession';
import { toolboxReview } from '../games/toolbox/review/toolboxReview';
import { ToolboxRoomScreen } from '../games/toolbox/room/ToolboxRoomScreen';
import { buildSecrethitlerTestLobby } from '../test-utils/secrethitlerState';
import { playStoryRelayTestRound } from '../test-utils/storyrelayState';
import { TESTIDS } from '../testids';
import * as alertPresets from '../utils/alertPresets';

vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentAvatarTile: () => null,
  ResidentSceneLayer: () => null,
}));

const room = {
  roomCode: '1234',
  roomId: 'preview-room',
  gameType: 'secrethitler',
  hostUserId: 'host',
  createdAt: new Date('2026-01-01T00:00:00Z'),
} as const;

function ReadyToolboxRoom({ session }: { readonly session: ToolboxRoomSession }) {
  const { user, loading } = useAuthContext();
  if (loading) return null;
  if (user === null) throw new Error('preview user is missing');
  return (
    <ToolboxRoomScreen
      room={toolboxPreviewRoom}
      entryReason={null}
      session={session}
      review={toolboxReview}
      onOpenMusicSettings={() => undefined}
      onOpenRoomSettings={() => undefined}
      onOpenUserSettings={() => undefined}
    />
  );
}

async function mountPreview(id: string, phase: string, page: 'room' | 'config') {
  const game = getPreviewGame(id);
  const [viewer] = game.viewers(phase);
  if (!viewer) throw new Error(`Missing viewer for ${id}/${phase}`);
  // The engine-backed room suspends on use(loadingModule); flush its retry before querying.
  const mount = () =>
    render(<PreviewScreen game={game} phase={phase} viewer={viewer.id} page={page} />);
  await act(mount);
}

async function mountRoomPreview(id: string, phase: string) {
  await mountPreview(id, phase, 'room');
  return screen.findByTestId(TESTIDS.roomBoardStatus);
}

function renderLiveToolbox(otherPlayers = 0, phase: 'active' | 'preparing' = 'active') {
  const initialState = buildScenario(phase, 'host', { otherPlayers, seatedOthers: 0 });
  const session = createPreviewRoomLink({
    initialState,
    identity: { room: toolboxPreviewRoom, userId: 'host' },
    engine: toolboxEngine,
    project: (state) => projectToolboxStateForUser(state, 'host'),
  });
  renderToolboxSession(session);
  return { session, initialState };
}

function renderToolboxSession(session: ToolboxRoomSession) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServiceProvider services={createPreviewServices('host')}>
        <MemoryRouter>
          <AuthProvider>
            <ReadyToolboxRoom session={session} />
          </AuthProvider>
        </MemoryRouter>
      </ServiceProvider>
    </QueryClientProvider>,
  );
}

describe('offline game preview', () => {
  it('constructs every scene with a linkable initial perspective', () => {
    for (const game of previewGames)
      for (const phase of game.phases) {
        const viewer = game.viewers(phase.id)[0];
        if (!viewer) throw new Error(`${game.id}/${phase.id}: missing viewer`);
        const params = new URLSearchParams({
          game: game.id,
          phase: phase.id,
          viewer: viewer.id,
          page: 'room',
        });
        expect(readPreviewScreenParameters(params.toString()).game).toBe(game);
      }
  });

  it('shares submissions across actors, steps one timer and rejects stale tasks', () => {
    const initial = playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } });
    const session = createSession(
      initial,
      storyRelayEngine,
      (state) => ({
        stage: state.phase,
        timer:
          state.deadlineAt === null
            ? undefined
            : { at: state.deadlineAt, command: { type: 'storyrelay.phase.settleExpired' } },
      }),
      'fixture',
      0,
    );
    const submit = (seat: number) => {
      const task = getStoryRelayTaskForSeat(initial, seat);
      if (!task) throw new Error('missing task');
      const { stepIndex, roundId, chainId } = task;
      return session.dispatch(
        { type: 'storyrelay.text.submit', stepIndex, roundId, chainId, text: `第${seat + 1}段` },
        { kind: 'user', userId: seat === 0 ? initial.hostUserId : `u${seat}` },
        null,
      );
    };
    for (const seat of initial.seatOrder) expect(submit(seat).kind).toBe('committed');
    expect(session.read().state.readySeats).toHaveLength(4);
    session.advance();
    expect(session.read().state.phase).toBe('transition');
    session.advance();
    expect(session.read().state.stepIndex).toBe(1);
    expect(submit(0).kind).toBe('rejected');
    expect(initial.readySeats).toHaveLength(0);
  });
  it('lets a member retry a failed join without reconnecting', async () => {
    const state = buildScenario('active', 'host', { otherPlayers: 0, seatedOthers: 0 });
    const decision = toolboxEngine.decide(
      state,
      { type: 'toolbox.member.leave' },
      {
        actor: { kind: 'user', userId: 'host' },
        controlledSeat: null,
        commandId: 'preview-leave',
        randomSeed: 'preview-leave',
        nowMs: 0,
      },
    );
    if (decision.kind !== 'commit') throw new Error('expected member leave');
    const initialState = decision.events.reduce(toolboxEngine.evolve, state);
    const session = createPreviewRoomLink({
      initialState,
      identity: { room: toolboxPreviewRoom, userId: 'host' },
      engine: toolboxEngine,
      project: (current) => projectToolboxStateForUser(current, 'host'),
    });
    const dispatch = vi.spyOn(session, 'dispatch').mockResolvedValueOnce({
      kind: 'rejected',
      commandId: 'failed-join',
      reason: 'VALIDATION_ERROR',
    });
    renderToolboxSession(session);
    fireEvent.click(await screen.findByRole('button', { name: '重试进入' }));
    await waitFor(() => expect(session.getSnapshot().room?.state.isViewerMember).toBe(true));
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('renders and resynchronizes a large roster without per-member profile requests', async () => {
    const fetchProfile = vi.spyOn(accountApi, 'fetchUserProfile');
    const { session } = renderLiveToolbox(50);
    expect(await screen.findByText('玩家 50')).toBeInTheDocument();
    expect(screen.getByText('房主（你）')).toBeInTheDocument();
    await act(async () => {
      await session.dispatch(
        { type: 'toolbox.member.join', profile: { displayName: '房主' } },
        { controlledSeat: null, label: '重新同步', durable: false },
      );
    });
    expect(fetchProfile).not.toHaveBeenCalled();
    fetchProfile.mockRestore();
  });

  it('shows the default avatar after a room profile clears its avatar', async () => {
    const { session } = renderLiveToolbox();
    const host = (await screen.findByText('房主（你）')).closest('li');
    if (host === null) throw new Error('Expected host roster entry');
    await act(async () => {
      await session.dispatch(
        { type: 'room.profile.update', profile: { avatarUrl: '' } },
        { controlledSeat: null, label: '更新头像', durable: false },
      );
    });
    expect(host.querySelector('.avatar-fallback')).not.toBeNull();
    expect(host.querySelector('img')).toBeNull();
  });

  it('allows profile sync for an unnumbered member without changing the seated default', async () => {
    const { session } = renderLiveToolbox();
    const updateProfile = vi.fn(async () =>
      session.dispatch(
        { type: 'room.profile.update', profile: { displayName: '新名字' } },
        { controlledSeat: null, label: '更新资料', durable: false },
      ),
    );
    const deps = {
      gameType: 'toolbox' as const,
      link: session,
      isUserSeated: () => false,
      canSwitchAccount: () => false,
      updateProfile,
      leaveSeat: updateProfile,
    };
    const defaultCapability = new LinkRoomAccountCapability(deps);
    const memberCapability = new LinkRoomAccountCapability({
      ...deps,
      canSyncProfile: (view, userId) => view.isViewerMember && view.viewerUserId === userId,
    });
    expect(defaultCapability.getSnapshot().canSyncProfile).toBe(false);
    expect(memberCapability.getSnapshot()).toMatchObject({ isSeated: false, canSyncProfile: true });
    await act(async () => {
      await memberCapability.updateProfile({ displayName: '新名字' });
    });
    expect(await screen.findByText('新名字（你）')).toBeInTheDocument();
  });

  it('updates only its in-memory room and rejects an unauthorized command', async () => {
    const fetchSpy = vi.spyOn(window, 'fetch');
    const hostLink = createPreviewRoomLink({
      initialState: buildSecrethitlerTestLobby(),
      identity: { room, userId: 'host' },
      engine: secrethitlerEngine,
      project: (state) => state,
    });
    const listener = vi.fn();
    hostLink.subscribe(listener);
    const result = await hostLink.dispatch(
      { type: 'secrethitler.roles.assign', gameSequence: 0 },
      { controlledSeat: null, label: '分配角色', durable: false },
    );
    expect(result.kind).toBe('committed');
    expect(hostLink.getSnapshot().room?.state.phase.kind).toBe('viewing');
    expect(listener).toHaveBeenCalledOnce();

    const playerLink = createPreviewRoomLink({
      initialState: buildSecrethitlerTestLobby(),
      identity: { room, userId: 'u1' },
      engine: secrethitlerEngine,
      project: (state) => state,
    });
    const rejected = await playerLink.dispatch(
      { type: 'secrethitler.roles.assign', gameSequence: 0 },
      { controlledSeat: null, label: '分配角色', durable: false },
    );
    expect(rejected.kind).toBe('rejected');
    expect(playerLink.getSnapshot().room?.state.phase.kind).toBe('lobby');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('explicitly refuses unsupported service operations', async () => {
    const services = createPreviewServices('host');
    await expect(services.roomDirectory.getRoom('1234')).rejects.toThrow('不支持离线预览');
    await expect(services.loadRoomLinks()).rejects.toThrow('不支持离线预览');
  });

  it('rejects unknown preview games, phases and viewers', () => {
    expect(() =>
      readPreviewScreenParameters('?game=missing&phase=lobby&viewer=0&page=room'),
    ).toThrow('Unknown preview game');
    expect(() =>
      readPreviewScreenParameters('?game=secrethitler&phase=lobby&viewer=99&page=room'),
    ).toThrow('无效的预览阶段或视角');
    expect(() =>
      readPreviewScreenParameters(
        '?game=toolbox&phase=preparing&viewer=host&page=room&otherPlayers=2&seatedOthers=3',
      ),
    ).toThrow('无效的预览人数');
    expect(
      readPreviewScreenParameters(
        '?game=toolbox&phase=preparing&viewer=host&page=room&otherPlayers=120&seatedOthers=95',
      ).population,
    ).toEqual({ otherPlayers: 120, seatedOthers: 95 });
  });

  it('opens the actual home and configuration screens', async () => {
    const game = getPreviewGame('secrethitler');
    const { unmount } = render(<PreviewScreen game={game} phase="lobby" viewer="0" page="home" />);
    expect(await screen.findByText('狼人面杀电子裁判助手')).toBeInTheDocument();
    const closeAnnouncement = screen.queryByRole('button', { name: '关闭公告' });
    if (closeAnnouncement !== null) fireEvent.click(closeAnnouncement);
    unmount();
    render(<PreviewScreen game={game} phase="lobby" viewer="2" page="config" />);
    expect(await screen.findByText('秘密希特勒设置')).toBeInTheDocument();
  });

  it('describes the Avalon board range once and counts proposals in attempts', async () => {
    await mountPreview('avalon', 'lobby', 'config');
    expect(await screen.findByText('支持 5 至 10 人，每种人数对应一套固定板子。')).toBeVisible();
    expect(screen.getByText('支持 3 至 5 次，每轮最后一次组队自动通过，不再投票。')).toBeVisible();
  });

  it('keeps the team split next to the single Decrypto player range', async () => {
    await mountPreview('decrypto', 'lobby', 'config');
    expect(await screen.findByText('支持 4 至 8 人，分为两队。')).toBeVisible();
  });

  it('keeps the win condition in the Spotmatch example and the time rule by the hand size', async () => {
    await mountPreview('spotmatch', 'lobby', 'config');
    expect(await screen.findByText(/先出完手牌者获胜。/)).toBeVisible();
    expect(screen.getByText('比赛不限时。')).toBeVisible();
  });

  it.each([
    ['avalon', '最多组队次数'],
    ['drawbluff', '每人作画轮数'],
  ])('names the %s step buttons separately from the player count', async (game, label) => {
    await mountPreview(game, 'lobby', 'config');
    for (const action of ['减少', '增加']) {
      expect(screen.getByRole('button', { name: `${action}人数` })).toBeVisible();
      expect(screen.getByRole('button', { name: `${action}${label}` })).toBeVisible();
    }
  });

  it('keeps state controls outside the page frame', async () => {
    render(<PreviewApp />);
    fireEvent.click(screen.getByRole('button', { name: '房间' }));
    await pickSelectValue(screen, '阶段', 'voting');
    await pickSelectValue(screen, '视角', '2');
    await waitFor(() =>
      expect(screen.getByTitle('游戏页面预览')).toHaveAttribute(
        'src',
        '?embedded=1&game=secrethitler&phase=voting&viewer=2&page=room',
      ),
    );
  });

  it('renders the real toolbox dice dialog against engine-applied commands', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="active" viewer="u1" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '骰子' }));
    const dialog = await screen.findByRole('dialog', { name: '我的骰盅' });
    expect(within(dialog).getByLabelText('骰子数量')).toHaveValue('5');
    expect(within(dialog).getByText('还没有摇骰')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('音效'));
    fireEvent.click(within(dialog).getByRole('button', { name: '摇骰' }));
    expect(
      await within(dialog).findByText('骰盅已摇好，点击骰盅查看', {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('list', { name: '我的骰子' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '掀开骰盅' }));
    expect(await within(dialog).findByText('骰盅已打开')).toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: '我的骰子' }).children).toHaveLength(5);
    fireEvent.click(within(dialog).getByRole('button', { name: '盖上骰盅' }));
    expect(within(dialog).queryByRole('list', { name: '我的骰子' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: '掀开骰盅' }));
    expect(within(dialog).queryByRole('button', { name: '亮骰' })).not.toBeInTheDocument();
  });

  it('keeps held dice and never lowers the count below them', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="revealed" viewer="u1" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '骰子' }));
    const dialog = await screen.findByRole('dialog', { name: '我的骰盅' });
    fireEvent.click(within(dialog).getByRole('button', { name: /^第1颗骰子/ }));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: /^第1颗骰子/ })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(within(dialog).getByText('下次摇骰生效 · 已固定 1 颗')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('骰子数量'), { target: { value: '1' } });
    await waitFor(() => expect(within(dialog).getByLabelText('骰子数量')).toHaveValue('1'));
    expect(within(dialog).getByRole('button', { name: '减少骰子数量' })).toBeDisabled();
    expect(within(dialog).getByText('取消固定后可继续减少数量')).toBeInTheDocument();
  });

  it.each([
    ['avalon', 'loyalServant', '忠臣×2'],
    ['secrethitler', 'liberal', '自由派×5'],
    ['fibking', 'fibber', '瞎掰王×2'],
    ['undercover', 'undercover', '卧底'],
  ])('opens the configured roles before dealing in %s', async (id, roleId, name) => {
    const status = await mountRoomPreview(id, 'lobby');
    expect(status).toHaveTextContent(/已入座 \d+ \/ \d+ 人/);
    expect(status).not.toHaveTextContent(/待开局|座位已满/);
    expect(status).not.toHaveTextContent('已发牌');
    expect(status.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining(`${id}.webp`),
    );
    expect(screen.getByRole('button', { name: '收起板子' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const role = screen.getByTestId(TESTIDS.boardInfoRoleChip(roleId));
    expect(role).toHaveAccessibleName(name);
    expect(role.querySelector('img')).toBeNull();
    fireEvent.click(role);
    expect(await screen.findByTestId(TESTIDS.roleIntroCloseButton)).toBeVisible();
    expect(status).not.toHaveTextContent('已查看');
  });

  it('shows a single preparation status before undercover words are ready', async () => {
    const status = await mountRoomPreview('undercover', 'preparing');
    expect(status).toHaveTextContent('正在准备词语');
    expect(screen.queryByText('准备词语')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重新准备' })).not.toBeInTheDocument();
  });

  it.each([
    ['fibking', '瞎掰王（4人）', '大聪明'],
    ['undercover', '谁是卧底（6人）', '卧底'],
  ])('names the %s role group only through its preview button', async (id, title, name) => {
    await mountRoomPreview(id, 'lobby');
    const board = within(screen.getByRole('group', { name: title }));
    expect(board.getAllByText(name)).toHaveLength(1);
    expect(board.getByRole('button', { name })).toBeVisible();
  });

  it('keeps the seat call and actual settings in the six-seat Avalon lobby', async () => {
    const status = await mountRoomPreview('avalon', 'lobby');
    expect(status).not.toHaveTextContent(/待开局|座位已满/);
    expect(status).toHaveTextContent('已入座 0 / 6 人');
    expect(status).toHaveTextContent('等待玩家入座');
    const board = screen.getByRole('group', { name: '阿瓦隆（6人）' });
    expect(board).toHaveTextContent('坏人');
    expect(board).toHaveTextContent('好人');
    expect(board).toHaveTextContent('投票方式');
    expect(board).toHaveTextContent('最多组队');
    const roles = within(board)
      .getAllByRole('button')
      .filter((button) => button.dataset.testid?.startsWith(TESTIDS.boardInfoRoleChip('')));
    expect(roles.length).toBeGreaterThan(0);
    for (const role of roles) expect(role.querySelector('img')).toBeNull();
    expect(within(board).getByText('投票方式').querySelector('img')).toHaveAttribute(
      'src',
      ballotArt,
    );
    expect(within(board).getByText('最多组队').querySelector('img')).toHaveAttribute(
      'src',
      flagArt,
    );
    fireEvent.click(within(board).getByRole('button', { name: '收起板子' }));
    expect(board).not.toHaveTextContent('忠臣');
    expect(status).toHaveTextContent('已入座 0 / 6 人');
  });

  it.each([
    'decrypto',
    'drawbluff',
    'drawguess',
    'forehead',
    'pictionary',
    'spotmatch',
    'storyrelay',
  ])('uses a plain lobby with public settings and no identity in %s', async (id) => {
    const status = await mountRoomPreview(id, 'lobby');
    expect(status).not.toHaveTextContent(/待开局|座位已满/);
    const art = status.querySelector('img');
    expect(art).toHaveAttribute('src', expect.stringContaining(`game-art/${id}.webp`));
    expect(art).toHaveAttribute('alt', '');
    expect(within(status).queryByRole('img')).toBeNull();
    const heading = screen.getByTestId(TESTIDS.roomGameSummaryTitle);
    expect(heading).toHaveTextContent('配置');
    const seats = screen.getAllByTestId(/^seat-tile-pressable-\d+$/);
    const occupied = seats.filter((seat) => seat.dataset.empty === 'false');
    expect(status).toHaveTextContent(`已入座 ${occupied.length} / ${seats.length} 人`);
    expect(heading.querySelector('img')).toBeNull();
    expect(screen.queryByText('本局板子')).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roomViewIdentityButton)).toBeNull();
    expect(screen.getAllByRole('term').length).toBeGreaterThan(0);
  });

  it('keeps the shortage on the start key and updates the deal as seats and cards change', async () => {
    const { session, initialState } = renderLiveToolbox(0, 'preparing');
    const board = await screen.findByTestId(TESTIDS.roomBoardStatus);
    const start = () => screen.getByRole('button', { name: '开始游戏' });
    const configure = async (cardsPerPlayer: number, configVersion: number) => {
      await act(async () => {
        await session.dispatch(
          {
            type: 'toolbox.config.update',
            config: {
              ...initialState.config,
              identity: { ...initialState.config.identity, cardsPerPlayer },
            },
            configVersion,
          },
          { controlledSeat: null, label: '设置工具', durable: false },
        );
      });
    };
    const reason = '身份牌不够分配，请在房间设置中调整';
    const summary = screen.getByTestId(TESTIDS.roomGameSummary);
    expect(summary).not.toHaveTextContent('本次工具');
    expect(summary).toHaveTextContent(/骰子\s*已启用/);
    expect(summary).toHaveTextContent(/身份牌\s*每人\s*1 张/);
    await configure(3, 0);
    expect(board).toHaveTextContent('等待房主开始游戏');
    expect(summary).toHaveTextContent(/每人\s*3 张/);
    expect(screen.queryByText(/还差.*张/)).toBeNull();
    expect(start()).toHaveAccessibleDescription(reason);
    expect(start()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: '离座' }));
    await waitFor(() => expect(board).toHaveTextContent('可以开始游戏'));
    expect(screen.queryByText(reason)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '入座' }));
    await waitFor(() => expect(start()).toHaveAccessibleDescription(reason));
    await configure(2, 1);
    expect(summary).toHaveTextContent(/每人\s*2 张/);
    expect(board).toHaveTextContent('可以开始游戏');
    expect(screen.queryByText(reason)).toBeNull();
    expect(start()).not.toHaveAttribute('aria-describedby');
  });

  it('keeps the full lock reason on start only while another toolbox command is pending', async () => {
    const { session } = renderLiveToolbox(0, 'preparing');
    const board = await screen.findByTestId(TESTIDS.roomBoardStatus);
    const dispatch = session.dispatch;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(session, 'dispatch').mockImplementationOnce(async (command, options) => {
      await pending;
      return dispatch(command, options);
    });
    fireEvent.click(screen.getByRole('button', { name: '离座' }));
    expect(await within(board).findByText('正在提交操作…')).toBeVisible();
    expect(screen.getByRole('button', { name: '开始游戏' })).toHaveAccessibleDescription(
      '有操作正在提交，请稍候',
    );
    await act(async () => release());
    await waitFor(() => expect(board).toHaveTextContent('可以开始游戏'));
    expect(screen.getByRole('button', { name: '开始游戏' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('switches the same unnumbered roster to plain settings when identities are disabled', async () => {
    const { session, initialState } = renderLiveToolbox(0, 'preparing');
    const status = await screen.findByTestId(TESTIDS.roomBoardStatus);
    const art = status.querySelector('img');
    expect(art).toHaveAttribute('src', expect.stringContaining('toolbox.webp'));
    expect(status).toHaveTextContent('已入座 2 人');
    expect(status).toHaveTextContent('可以开始游戏');
    expect(screen.getByRole('button', { name: '侦探' })).toBeVisible();
    await act(async () => {
      await session.dispatch(
        {
          type: 'toolbox.config.update',
          config: { ...initialState.config, tools: ['dice'] },
          configVersion: 0,
        },
        { controlledSeat: null, label: '设置工具', durable: false },
      );
    });
    expect(status.querySelector('img')).toBe(art);
    expect(status).toHaveTextContent('已入座 2 人');
    expect(status).toHaveTextContent('工具可用');
    expect(screen.getByTestId(TESTIDS.roomGameSummary)).toHaveTextContent(/骰子\s*已启用/);
    expect(screen.getByTestId(TESTIDS.roomGameSummary)).not.toHaveTextContent('身份牌');
    expect(status).not.toHaveTextContent('可以开始游戏');
    expect(within(status).queryByRole('img')).toBeNull();
    expect(screen.queryByText('本局板子')).toBeNull();
    expect(screen.getByRole('group', { name: '聚会工具（3人）' })).toHaveTextContent('配置');
    expect(
      within(screen.getByRole('list', { name: '已入座' })).getAllByRole('listitem'),
    ).toHaveLength(2);
  });

  it.each([
    ['werewolf', 'assigned', 12, '查看身份'],
    ['avalon', 'viewing', 5, '查看身份'],
    ['secrethitler', 'viewing', 8, '查看身份'],
    ['fibking', 'viewing', 4, '查看身份'],
    ['undercover', 'viewing', 6, '查看词卡'],
  ] as const)(
    'keeps the public lineup separate from the first private view in %s',
    async (id, phase, count, label) => {
      const status = await mountRoomPreview(id, phase);
      expect(within(status).getByTestId(TESTIDS.actionMessage)).toHaveTextContent(
        `已查看 0 / ${count} 人`,
      );
      expect(status).not.toHaveTextContent(/请点击|私下查看|复查请保密/);
      expect(status).toHaveTextContent('已发牌');
      expect(status).toHaveTextContent(`已查看 0 / ${count} 人`);
      expect(status.querySelector('img')).toHaveAttribute(
        'src',
        expect.stringContaining(`${id}.webp`),
      );
      const toggle = screen.getByRole('button', { name: '展开板子' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(screen.getByRole('button', { name: '收起板子' }));
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByTestId(TESTIDS.roomViewIdentityButton)).toHaveAccessibleName(label);
      expect(status).toHaveTextContent(`已查看 0 / ${count} 人`);
    },
  );

  it('shows the automatically dealt identity without drawing', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="active" viewer="u1" page="room" />);
    const status = await screen.findByTestId(TESTIDS.roomBoardStatus);
    expect(status).toHaveTextContent('已发牌');
    expect(status).not.toHaveTextContent('已查看');
    fireEvent.click(await screen.findByRole('button', { name: '查看身份' }));
    const dialog = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(dialog).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: '抽一张身份牌' })).not.toBeInTheDocument();
  });

  it('starts identity in the real room and hides seat controls', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '开始游戏' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看身份' }));
    const dialog = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(dialog).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '离座' })).not.toBeInTheDocument();
  });

  it('closes the dice dialog when another host device disables the tool', async () => {
    const notice = vi.spyOn(alertPresets, 'showNoticeToast');
    const { session, initialState } = renderLiveToolbox();
    expect(await screen.findByText('房主（你）')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '骰子' }));
    expect(await screen.findByRole('dialog', { name: '我的骰盅' })).toBeInTheDocument();
    await act(async () => {
      await session.dispatch(
        {
          type: 'toolbox.config.update',
          config: { ...initialState.config, tools: ['identity'] },
          configVersion: 0,
        },
        { controlledSeat: null, label: '设置工具', durable: false },
      );
    });
    expect(screen.queryByRole('dialog', { name: '我的骰盅' })).not.toBeInTheDocument();
    expect(notice).toHaveBeenCalledWith('骰子已关闭', '房主已取消选择骰子。');
    notice.mockRestore();
  });

  it('closes the identity dialog when another host device ends the round', async () => {
    const notice = vi.spyOn(alertPresets, 'showNoticeToast');
    const { session, initialState } = renderLiveToolbox();
    if (initialState.phase.kind !== 'active') throw new Error('expected active identity');
    const { sessionId } = initialState.phase;
    fireEvent.click(await screen.findByRole('button', { name: '查看身份' }));
    expect(await screen.findByRole('dialog', { name: '我的身份' })).toBeInTheDocument();
    await act(async () => {
      await session.dispatch(
        { type: 'toolbox.session.end', sessionId },
        { controlledSeat: null, label: '结束身份', durable: false },
      );
    });
    expect(screen.queryByRole('dialog', { name: '我的身份' })).not.toBeInTheDocument();
    expect(notice).toHaveBeenCalledWith('身份已结束', '本次身份已清空。');
    expect(screen.getByRole('button', { name: '骰子' })).toBeInTheDocument();
    notice.mockRestore();
  });

  it('ends identity while retaining the host seat and dice', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="drawn" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '菜单' }));
    fireEvent.click(await screen.findByRole('button', { name: '结束身份' }));
    const confirm = await screen.findByRole('alertdialog', { name: '结束身份？' });
    fireEvent.click(within(confirm).getByRole('button', { name: '结束身份' }));
    expect(await screen.findByRole('button', { name: '离座' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '骰子' })).toBeInTheDocument();
  });

  it('stands the guide in the lookup bar before tools start, and configuration in the menu after', async () => {
    const game = getPreviewGame('toolbox');
    const guideTestID = TESTIDS.roomGuideButton('toolbox');
    const { unmount } = render(
      <PreviewScreen game={game} phase="preparing" viewer="host" page="room" />,
    );
    const lobbyLookups = await screen.findByTestId(TESTIDS.roomActionZoneLookups);
    expect(within(lobbyLookups).getByTestId(guideTestID)).toHaveAccessibleName('玩法');
    expect(within(lobbyLookups).queryByTestId(TESTIDS.roomConfigurationButton)).toBeNull();
    fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
    const lobbyMenu = await screen.findByTestId(TESTIDS.roomMenuSheet);
    expect(within(lobbyMenu).queryByTestId(guideTestID)).toBeNull();
    unmount();

    render(<PreviewScreen game={game} phase="active" viewer="host" page="room" />);
    const dealtLookups = await screen.findByTestId(TESTIDS.roomActionZoneLookups);
    expect(within(dealtLookups).queryByTestId(TESTIDS.roomConfigurationButton)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roomGameSummaryTitle)).toBeNull();
    expect(within(dealtLookups).queryByTestId(guideTestID)).toBeNull();
    fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
    const dealtMenu = await screen.findByTestId(TESTIDS.roomMenuSheet);
    expect(within(dealtMenu).getByTestId(TESTIDS.roomConfigurationButton)).toBeVisible();
    const manual = within(roomMenuSection(within(dealtMenu), '手册'));
    expect(manual.getByTestId(guideTestID)).toHaveTextContent('玩法');
  });

  it('lets only the host start, and seats join through the action zone', async () => {
    const game = getPreviewGame('toolbox');
    const { unmount } = render(
      <PreviewScreen game={game} phase="preparing" viewer="spectator" page="room" />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '入座' }));
    expect(await screen.findByRole('button', { name: '离座' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: '菜单' }));
    expect(screen.queryByRole('button', { name: '清空座位' })).not.toBeInTheDocument();
    unmount();
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '移除 小明 的入座' }));
    const unseated = await screen.findByRole('list', { name: '未入座' });
    expect(within(unseated).getByText('小明')).toBeInTheDocument();
  });

  it('lets late members use dice but not identity during a round', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="drawn" viewer="spectator" page="room" />);
    expect(await screen.findByRole('button', { name: '骰子' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '入座' })).not.toBeInTheDocument();
  });

  it('requires a tool before creating a room in the real configuration screen', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="config" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /骰子/ }));
    expect(screen.getByText('请至少选择一个工具')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '创建房间' })).toBeDisabled();
  });

  it('configures identity cards in a dialog opened from the entry card', async () => {
    const game = getPreviewGame('toolbox');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="config" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /身份牌/ }));
    expect(screen.getByText('请先配置身份牌')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '创建房间' })).toBeDisabled();
    expect(screen.queryByLabelText('身份名称')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /身份配置/ }));
    const dialog = await screen.findByRole('dialog', { name: '配置身份牌' });
    fireEvent.change(within(dialog).getByLabelText('身份名称'), { target: { value: '侦探' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '完成' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /侦探×1/ })).toBeInTheDocument();
    expect(screen.queryByText('请先配置身份牌')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '创建房间' })).toBeEnabled();
  });

  it('applies the simulated population to the engine-built room', async () => {
    const game = getPreviewGame('toolbox');
    render(
      <PreviewScreen
        game={game}
        phase="preparing"
        viewer="spectator"
        page="room"
        population={{ otherPlayers: 120, seatedOthers: 95 }}
      />,
    );
    const seated = await screen.findByRole('list', { name: '已入座' });
    expect(within(seated).getAllByRole('listitem')).toHaveLength(97);
    expect(screen.getByRole('group', { name: '聚会工具（123人）' })).toBeVisible();
    const status = screen.getByTestId(TESTIDS.roomBoardStatus);
    expect(status).toHaveTextContent(/^已入座 97 人等待房主开始游戏$/);
  });

  it('lets an unseated member use dice before identity starts', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="preparing" viewer="spectator" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '骰子' }));
    const dialog = await screen.findByRole('dialog', { name: '我的骰盅' });
    expect(within(dialog).getByText('还没有摇骰')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
  });

  it('locks the roster only while the host runs identity', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    expect(await screen.findByRole('button', { name: '骰子' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '离座' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '发放身份' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始游戏' }));
    expect(screen.queryByRole('button', { name: '离座' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '身份牌' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除 小明 的入座' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '骰子' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '查看身份' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '查看身份' }));
    let identityView = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(identityView).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(1);
    expect(
      within(identityView).queryByRole('button', { name: '抽一张身份牌' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(identityView).getByRole('button', { name: '关闭详情' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '我的身份' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '菜单' }));
    fireEvent.click(await screen.findByRole('button', { name: '结束身份' }));
    const confirm = await screen.findByRole('alertdialog', { name: '结束身份？' });
    fireEvent.click(within(confirm).getByRole('button', { name: '结束身份' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '移除 小明 的入座' })).toBeEnabled(),
    );
    expect(screen.getByRole('button', { name: '离座' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始游戏' }));
    fireEvent.click(screen.getByRole('button', { name: '查看身份' }));
    identityView = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(identityView).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(1);
  });

  it('blocks late members from joining the identity round while keeping dice available', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="active" viewer="spectator" page="room" />);
    expect(await screen.findByRole('list', { name: '未入座' })).toBeInTheDocument();
    expect(screen.queryByText('身份进行中，名单已锁定。')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '骰子' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: '入座' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
  });

  it('resets dice when disabled and re-enabled without stopping identity', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="revealed" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '菜单' }));
    fireEvent.click(await screen.findByRole('button', { name: '设置工具' }));
    const settings = await screen.findByRole('dialog', { name: '设置工具' });
    expect(within(settings).getByRole('checkbox', { name: /身份牌/ })).toBeDisabled();
    fireEvent.click(within(settings).getByRole('checkbox', { name: /骰子/ }));
    fireEvent.click(within(settings).getByRole('checkbox', { name: /骰子/ }));
    fireEvent.click(within(settings).getByRole('button', { name: '完成' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '设置工具' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '骰子' }));
    const dice = await screen.findByRole('dialog', { name: '我的骰盅' });
    expect(within(dice).getByText('还没有摇骰')).toBeInTheDocument();
    expect(screen.queryByText('身份进行中，名单已锁定。')).not.toBeInTheDocument();
  });

  it('moves a removed member into the unseated group without leaving the room', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    const remove = await screen.findByRole('button', { name: '移除 小明 的入座' });
    expect(
      within(screen.getByRole('list', { name: '已入座' })).getByText('小明'),
    ).toBeInTheDocument();
    fireEvent.click(remove);
    expect(
      within(screen.getByRole('list', { name: '未入座' })).getByText('小明'),
    ).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '聚会工具（6人）' })).toBeInTheDocument();
  });

  it('prevents identity from starting when the configured deck is too small', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '菜单' }));
    fireEvent.click(await screen.findByRole('button', { name: '设置工具' }));
    let settings = await screen.findByRole('dialog', { name: '设置工具' });
    fireEvent.click(within(settings).getByRole('button', { name: '配置身份牌' }));
    const editor = await screen.findByRole('dialog', { name: '配置身份牌' });
    await pickSelectOption(within(editor), '身份', '旅人');
    expect(within(editor).getByLabelText('身份名称')).toHaveValue('旅人');
    fireEvent.change(within(editor).getByLabelText('数量', { exact: true }), {
      target: { value: '1' },
    });
    expect(within(editor).getByText(/共 2 张/)).toBeInTheDocument();
    fireEvent.click(within(editor).getByRole('button', { name: '完成' }));
    settings = await screen.findByRole('dialog', { name: '设置工具' });
    fireEvent.click(within(settings).getByRole('button', { name: '完成' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '设置工具' })).not.toBeInTheDocument(),
    );
    const start = screen.getByRole('button', { name: '开始游戏' });
    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveAccessibleDescription('身份牌还差 3 张');
    fireEvent.click(start);
    expect(await screen.findByText('身份牌还差 3 张')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '查看身份' })).not.toBeInTheDocument();
  });

  it('lets a seated player see the identity already distributed to them', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="active" viewer="u1" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '查看身份' }));
    const identity = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(identity).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(1);
    expect(
      within(identity).queryByRole('button', { name: '抽一张身份牌' }),
    ).not.toBeInTheDocument();
  });

  it('distributes the configured number of cards to each participant', async () => {
    const game = getPreviewGame('toolbox-independent');
    render(<PreviewScreen game={game} phase="preparing" viewer="host" page="room" />);
    fireEvent.click(await screen.findByRole('button', { name: '菜单' }));
    fireEvent.click(await screen.findByRole('button', { name: '设置工具' }));
    let settings = await screen.findByRole('dialog', { name: '设置工具' });
    fireEvent.click(within(settings).getByRole('button', { name: '配置身份牌' }));
    const editor = await screen.findByRole('dialog', { name: '配置身份牌' });
    await pickSelectOption(within(editor), '身份', '旅人');
    expect(within(editor).getByLabelText('身份名称')).toHaveValue('旅人');
    fireEvent.change(within(editor).getByLabelText('数量', { exact: true }), {
      target: { value: '9' },
    });
    fireEvent.click(within(editor).getByRole('button', { name: '增加每人身份牌数量' }));
    fireEvent.click(within(editor).getByRole('button', { name: '完成' }));
    settings = await screen.findByRole('dialog', { name: '设置工具' });
    fireEvent.click(within(settings).getByRole('button', { name: '完成' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '设置工具' })).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: '开始游戏' }));
    fireEvent.click(screen.getByRole('button', { name: '查看身份' }));
    const identity = await screen.findByRole('dialog', { name: '我的身份' });
    expect(within(identity).getByRole('list', { name: '我的身份牌' }).children).toHaveLength(2);
  });
});
