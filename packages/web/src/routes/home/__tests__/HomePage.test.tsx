/** Home: create / join entries, the hero picture, the recent room, guide entry, announcements and badges. */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router';

import { ACCOUNT_ENTRY_CLASS } from '@/components/avatar/AccountAvatar';
import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import { addRecentRoom, getRecentRooms } from '@/features/room/services/recentRooms';
import type { ClientGameModeOption } from '@/games/catalog';
import { RoomPage } from '@/routes/room/RoomPage';
import { TESTIDS } from '@/testids';
import { assetLog } from '@/utils/logger';

import { HomePage } from '../HomePage';

const mocks = vi.hoisted(() => ({
  catalog: {
    GAME_ROLE_PORTRAITS: [{ image: { gameType: 'avalon', roleId: 'merlin', url: '/merlin.webp' } }],
    GAME_MODE_OPTIONS: [
      {
        gameType: 'werewolf',
        displayName: '游戏1',
        artUrl: '/cover-werewolf.webp',
        Icon: () => null,
        tier: 'main',
        coverFill: '#4F46E5',
        // Home draws no game box; the picker's own tests do.
        boxArt: { id: 'werewolf', src: '', srcSet: '', width: 1, height: 1 },
      },
    ] as ClientGameModeOption[],
    GAME_CREATE_OPTIONS: [] as ClientGameModeOption[],
    GAME_HOME_CREATE_OPTIONS: [
      {
        gameType: 'toolbox',
        displayName: '聚会工具',
        artUrl: '/cover-toolbox.webp',
        Icon: () => null,
        tier: 'mini',
        createPlacement: 'home',
        coverFill: '#4F46E5',
        // Home draws no game box; the picker's own tests do.
        boxArt: { id: 'toolbox', src: '', srcSet: '', width: 1, height: 1 },
      },
    ] as ClientGameModeOption[],
    GAME_ANNOUNCEMENT_TABS: [],
    gameModePresentation: (gameType: string) => ({
      displayName: gameType === 'secrethitler' ? '秘密希特勒' : '狼人杀',
      Icon: () => null,
      tier: 'main',
      coverFill: '#4F46E5',
      artUrl: `/cover-${gameType}.webp`,
    }),
  },
  version: { APP_VERSION: 'v2.9.0' },
  useAuthContext: vi.fn(),
  useUnreadFeedback: vi.fn(),
  useGachaStatusQuery: vi.fn(),
  hasSeenAnnouncement: vi.fn(),
  markAnnouncementSeen: vi.fn(),
  requestLogin: vi.fn(),
  getRoom: vi.fn<(roomCode: string) => Promise<RoomRecord | null>>(),
  toastInfo: vi.fn(),
  handleError: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: mocks.useAuthContext }));
vi.mock('@/features/auth/loginRequests', () => ({ requestLogin: mocks.requestLogin }));
vi.mock('@/features/feedback/queries/useUnreadFeedback', () => ({
  useUnreadFeedback: mocks.useUnreadFeedback,
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: mocks.useGachaStatusQuery,
}));
vi.mock('@/features/home/services/announcementReceiptStore', () => ({
  hasSeenAnnouncement: mocks.hasSeenAnnouncement,
  markAnnouncementSeen: mocks.markAnnouncementSeen,
}));
// Entry-image warming is covered by app/__tests__/pageEntryImages.contract.test.tsx.
vi.mock('@/features/gacha/pack/useWarmGachaPage', () => ({ useWarmGachaPage: () => {} }));
vi.mock('@/games/catalog', () => mocks.catalog);
vi.mock('@/routes/settings/SettingsPage', () => ({ SettingsContent: () => null }));
vi.mock('@/routes/settings/MusicSettingsPage', () => ({ MusicSettingsContent: () => null }));
vi.mock('@/games/clientModules', () => ({
  useClientGameModule: () => ({
    roomScreen: ({ room }: { room: RoomRecord }) => <p>{room.roomId}</p>,
  }),
}));
vi.mock('@/config/version', () => mocks.version);
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({
    roomDirectory: { getRoom: mocks.getRoom },
    releaseRoomLinksOutside: vi.fn(),
  }),
}));
vi.mock('@/components/AppToaster', () => ({ toast: { info: mocks.toastInfo } }));
vi.mock('@/utils/errorPipeline', () => ({ handleError: mocks.handleError }));

const SIGNED_IN = {
  user: {
    id: 'test-user',
    displayName: 'Test',
    email: null,
    avatarUrl: null,
    isAnonymous: false,
  },
  loading: false,
  error: null,
};

function HeroIcon() {
  return <svg />;
}

function modeOption(index: number): ClientGameModeOption {
  return {
    // Synthetic game types keep the hero keys unique; only the count matters here.
    gameType: `game-${index}` as GameType,
    displayName: `游戏${index + 1}`,
    artUrl: `/cover-${index}.webp`,
    Icon: HeroIcon,
    tier: 'main',
    coverFill: '#4F46E5',
    // Home draws no game box; the picker's own tests do.
    boxArt: { id: 'werewolf', src: '', srcSet: '', width: 1, height: 1 },
  };
}

function setModeOptionCount(count: number) {
  mocks.catalog.GAME_MODE_OPTIONS = Array.from({ length: count }, (_, index) => modeOption(index));
  mocks.catalog.GAME_CREATE_OPTIONS = mocks.catalog.GAME_MODE_OPTIONS;
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderHome(component = HomePage, destination = LocationProbe) {
  const router = createMemoryRouter([
    { path: '/', Component: component },
    {
      element: <Outlet context={{ roomId: null, bind: vi.fn() }} />,
      children: [{ path: '/room/:roomCode', Component: destination }],
    },
    { path: '*', Component: LocationProbe },
  ]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const OWNER = 'test-user';

function room(roomCode: string, gameType: RoomRecord['gameType'] = 'werewolf') {
  return { roomCode, roomId: `room-${roomCode}`, gameType };
}

function liveRoom(roomCode: string, gameType: RoomRecord['gameType'] = 'werewolf'): RoomRecord {
  return {
    ...room(roomCode, gameType),
    hostUserId: 'host',
    createdAt: new Date('2026-12-15T12:00:00Z'),
  };
}

describe('HomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setModeOptionCount(1);
    mocks.version.APP_VERSION = 'v2.9.0';
    mocks.useAuthContext.mockReturnValue({ user: null, loading: false, error: null });
    mocks.useUnreadFeedback.mockReturnValue({
      data: undefined,
      isError: false,
      setUnreadFeedbackCount: vi.fn(),
    });
    mocks.useGachaStatusQuery.mockReturnValue({ data: undefined });
    mocks.hasSeenAnnouncement.mockReturnValue(true);
  });

  describe('Rendering', () => {
    it('renders the main menu items', () => {
      renderHome();

      expect(screen.getByText('创建房间')).toBeInTheDocument();
      expect(screen.getByText('进入房间')).toBeInTheDocument();
      expect(screen.getByTestId(TESTIDS.homeCreateRoomButton)).toHaveAccessibleName(
        /创建房间.*推理 · 绘画 · 聚会.*1 款游戏/,
      );
    });

    it('renders the app title', () => {
      renderHome();

      expect(screen.getByRole('heading', { name: '狼人面杀电子裁判助手' })).toHaveTextContent(
        /^狼人面杀电子裁判助手$/,
      );
    });

    it('renders the guide as a tactile key and the account entry as the plain avatar link', () => {
      renderHome();

      expect(screen.getByTestId(TESTIDS.homeGuideButton)).toHaveClass('icon-button');
      const account = screen.getByRole('link', { name: '设置' });
      expect(account).toBe(screen.getByTestId(TESTIDS.homeSettingsButton));
      expect(account).toHaveClass(ACCOUNT_ENTRY_CLASS);
      expect(account).not.toHaveClass('icon-button');
    });

    it('renders the signed-in avatar directly inside the account entry', () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      renderHome();

      const account = screen.getByTestId(TESTIDS.homeSettingsButton);
      // No wrapper between the entry and the avatar may re-shape it.
      expect(within(account).getByRole('img', { name: '头像' }).parentElement).toBe(account);
    });
  });

  describe('Navigation', () => {
    it('opens the game picker in create purpose when creating a room', async () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      renderHome();

      await userEvent.click(screen.getByText('创建房间'));

      expect(await screen.findByTestId('location')).toHaveTextContent('/games?purpose=create');
    });

    it('opens party tools below create room through the authenticated creation flow', async () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      renderHome();

      const createRoom = screen.getByTestId(TESTIDS.homeCreateRoomButton);
      const tools = screen.getByRole('button', { name: /聚会工具/ });
      expect(
        createRoom.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.queryByRole('region', { name: '今日角色' })).not.toBeInTheDocument();
      await userEvent.click(tools);
      expect(await screen.findByTestId('location')).toHaveTextContent(
        '/game/toolbox/config/create',
      );
    });

    it('requires login before opening party tools', async () => {
      mocks.requestLogin.mockResolvedValue('signedIn');
      renderHome();

      await userEvent.click(screen.getByRole('button', { name: /聚会工具/ }));
      expect(mocks.requestLogin).toHaveBeenCalledOnce();
      expect(await screen.findByTestId('location')).toHaveTextContent(
        '/game/toolbox/config/create',
      );
    });

    it('opens the card packs through a link, not a key', async () => {
      renderHome();

      const packs = screen.getByRole('link', { name: '卡包' });
      expect(packs).toBe(screen.getByTestId(TESTIDS.homeGachaButton));
      expect(packs).toHaveAttribute('href', '/gacha');
      expect(packs.firstElementChild).toHaveClass('card-face', 'icon-tile');
      await userEvent.click(packs);
      expect(await screen.findByTestId('location')).toHaveTextContent('/gacha');
    });

    it('navigates to settings when the settings entry is pressed', async () => {
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeSettingsButton));

      expect(await screen.findByTestId('location')).toHaveTextContent('/settings');
    });

    it('opens the sole game guide directly', async () => {
      mocks.catalog.GAME_MODE_OPTIONS = [{ ...modeOption(0), gameType: 'werewolf' }];
      renderHome();

      await userEvent.click(screen.getByRole('button', { name: '游戏图鉴' }));

      expect(await screen.findByTestId('location')).toHaveTextContent('/game/werewolf/guide');
    });

    it('opens the game picker in guide purpose when several games exist', async () => {
      setModeOptionCount(2);
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeGuideButton));

      expect(await screen.findByTestId('location')).toHaveTextContent('/games?purpose=guide');
    });
  });

  describe('Create card', () => {
    it('loads only one catalog portrait at high priority without the scenery', () => {
      setModeOptionCount(10);
      renderHome();

      const picture = within(screen.getByTestId(TESTIDS.homeCreateRoomButton)).getByAltText('');
      expect(picture).toHaveAttribute('src', '/merlin.webp');
      expect(picture).toHaveAttribute('fetchpriority', 'high');
      expect(picture).not.toHaveAttribute('loading');
      expect(screen.getByText('10 款游戏')).toBeInTheDocument();
    });

    it('dims the sign-in keys and holds the recent row as a skeleton while sign-in is pending', () => {
      mocks.useAuthContext.mockReturnValue({ user: null, loading: true, error: null });
      renderHome();

      expect(screen.getByTestId(TESTIDS.homeCreateRoomButton)).toBeDisabled();
      expect(screen.getByTestId(TESTIDS.homeEnterRoomButton)).toBeDisabled();
      expect(screen.getByRole('button', { name: /聚会工具/ })).toBeDisabled();
      // Busy, inert and hidden from assistive tech together; nothing in it to read.
      const skeleton = screen.getByTestId(TESTIDS.homeRecentSkeleton);
      expect(skeleton).toHaveAttribute('aria-busy', 'true');
      expect(skeleton).toHaveAttribute('aria-hidden', 'true');
      expect(skeleton).toHaveAttribute('inert');
      expect(skeleton).toHaveTextContent('');
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('keeps the picture when coming back to Home within the page load', async () => {
      vi.resetModules();
      const fresh = await import('../HomePage');
      const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.99);
      const router = renderHome(fresh.HomePage);
      const shown = screen.getByTestId(TESTIDS.homeHeroImage).getAttribute('data-hero');

      await userEvent.click(screen.getByTestId(TESTIDS.homeSettingsButton));
      expect(await screen.findByTestId('location')).toHaveTextContent('/settings');
      await router.navigate('/');

      expect(await screen.findByTestId(TESTIDS.homeHeroImage)).toHaveAttribute('data-hero', shown);
      random.mockRestore();
    });

    it('logs a picture that fails to load and keeps the card', () => {
      const logError = vi.spyOn(assetLog, 'warn');
      renderHome();
      const picture = within(screen.getByTestId(TESTIDS.homeHeroImage)).getByAltText('');

      fireEvent.error(picture);

      expect(logError).toHaveBeenCalledWith(
        '角色立绘加载失败',
        mocks.catalog.GAME_ROLE_PORTRAITS[0]?.image,
      );
      expect(screen.getByTestId(TESTIDS.homeCreateRoomButton)).toBeInTheDocument();
      logError.mockRestore();
    });
  });

  describe('Recent room', () => {
    beforeEach(() => {
      localStorage.clear();
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
    });

    it('holds an empty slot, not a key, without a room', () => {
      renderHome();

      expect(screen.getByTestId(TESTIDS.homeRecentEmpty)).toHaveTextContent('最近房间无记录');
      expect(screen.queryByTestId(TESTIDS.homeReturnLastGameButton)).toBeNull();
    });

    it('offers the last room by code and game, and all of them past one', () => {
      addRecentRoom(OWNER, room('2345'));
      addRecentRoom(OWNER, room('1234', 'secrethitler'));
      renderHome();

      expect(screen.getByTestId(TESTIDS.homeReturnLastGameButton)).toHaveTextContent(
        '回到 1234秘密希特勒',
      );
      expect(screen.getByRole('button', { name: '全部 2 个最近房间' })).toBeInTheDocument();
    });

    it('pairs each room with its game and cover, showing status only when unavailable', async () => {
      addRecentRoom(OWNER, room('2345'));
      addRecentRoom(OWNER, room('1234', 'secrethitler'));
      mocks.getRoom.mockImplementation(async (code) => {
        if (code === '2345') throw new TypeError('Failed to fetch');
        return liveRoom(code, 'secrethitler');
      });
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeRecentAllButton));
      const ready = await screen.findByTestId(TESTIDS.recentRoomJoin('1234'));
      await waitFor(() => expect(ready).toBeEnabled());
      expect(ready).toHaveAccessibleName(/秘密希特勒.*1234/);
      expect(within(ready).getByAltText('')).toHaveAttribute('src', '/cover-secrethitler.webp');
      expect(ready).not.toHaveTextContent(/在线|检查中/);
      expect(ready).toHaveTextContent(/\d\d:\d\d/);

      const failed = screen.getByTestId(TESTIDS.recentRoomJoin('2345'));
      await within(failed).findByText('网络异常');
      expect(failed).toBeDisabled();
      expect(failed).toHaveAccessibleName(/狼人杀.*2345/);
      expect(within(failed).getByAltText('')).toHaveAttribute('src', '/cover-werewolf.webp');
    });

    it('disables only the refused entry when a foreground recheck replaces an online result', async () => {
      addRecentRoom(OWNER, room('2345'));
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockImplementation(async (code) => liveRoom(code));
      renderHome();
      await userEvent.click(screen.getByTestId(TESTIDS.homeRecentAllButton));
      const admitted = await screen.findByTestId(TESTIDS.recentRoomJoin('1234'));
      const refused = screen.getByTestId(TESTIDS.recentRoomJoin('2345'));
      await waitFor(() => expect(refused).toBeEnabled());
      mocks.getRoom.mockImplementation(async (code) => {
        if (code === '2345') throw new Error('RATE_LIMITED');
        return liveRoom(code);
      });
      try {
        act(() => {
          focusManager.setFocused(false);
          focusManager.setFocused(true);
        });
        await within(refused).findByText('网络异常');
        expect(refused).toBeDisabled();
        expect(admitted).toBeEnabled();
        expect(getRecentRooms(OWNER)).toHaveLength(2);
      } finally {
        focusManager.setFocused(undefined);
      }
    });

    it('shows no all-rooms key for a single room', () => {
      addRecentRoom(OWNER, room('1234'));
      renderHome();

      expect(screen.queryByTestId(TESTIDS.homeRecentAllButton)).toBeNull();
    });

    it('enters the last room once the lookup finds it online', async () => {
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockResolvedValue(liveRoom('1234'));
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));

      expect(mocks.getRoom).toHaveBeenCalledWith('1234');
      expect(await screen.findByTestId('location')).toHaveTextContent('/room/1234');
    });

    it.each(['shortcut', 'list'])(
      'stops at a recycled code after an online %s check',
      async (source) => {
        addRecentRoom(OWNER, room('2345'));
        addRecentRoom(OWNER, room('1234'));
        let checked = false;
        mocks.getRoom.mockImplementation(async (code) => {
          if (code !== '1234') return liveRoom(code);
          if (checked) return { ...liveRoom(code), roomId: 'replacement' };
          checked = true;
          return liveRoom(code);
        });
        renderHome(HomePage, RoomPage);
        if (source === 'list') {
          await userEvent.click(screen.getByTestId(TESTIDS.homeRecentAllButton));
          const button = await screen.findByTestId(TESTIDS.recentRoomJoin('1234'));
          await waitFor(() => expect(button).toBeEnabled());
          await userEvent.click(button);
        } else await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));
        await screen.findByText('房间不存在');
        expect(mocks.getRoom.mock.calls.filter(([code]) => code === '1234')).toHaveLength(2);
      },
    );

    it('drops a closed room and opens the remaining rooms', async () => {
      addRecentRoom(OWNER, room('2345'));
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockImplementation((roomCode) =>
        Promise.resolve(roomCode === '1234' ? null : liveRoom(roomCode)),
      );
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));

      expect(await screen.findByTestId(TESTIDS.recentRoomsModal)).toBeInTheDocument();
      expect(getRecentRooms(OWNER).map(({ roomCode }) => roomCode)).toEqual(['2345']);
    });

    it('drops the only closed room, says so, and falls back to the empty slot', async () => {
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockResolvedValue(null);
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));

      expect(await screen.findByTestId(TESTIDS.homeRecentEmpty)).toBeInTheDocument();
      expect(mocks.toastInfo).toHaveBeenCalledWith('房间已关闭');
      expect(getRecentRooms(OWNER)).toEqual([]);
    });

    it('keeps the room when the lookup fails', async () => {
      addRecentRoom(OWNER, room('1234'));
      const failure = new TypeError('Failed to fetch');
      mocks.getRoom.mockRejectedValue(failure);
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));

      await waitFor(() =>
        expect(mocks.handleError).toHaveBeenCalledWith(
          failure,
          expect.objectContaining({ label: '回到最近房间' }),
        ),
      );
      expect(getRecentRooms(OWNER)).toHaveLength(1);
      expect(screen.getByTestId(TESTIDS.homeReturnLastGameButton)).toBeInTheDocument();
    });

    it('draws the key busy while the lookup runs', async () => {
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockReturnValue(new Promise(() => undefined));
      renderHome();

      const key = screen.getByTestId(TESTIDS.homeReturnLastGameButton);
      await userEvent.click(key);

      expect(key).toHaveAttribute('aria-busy', 'true');
      expect(key.querySelector('progress')).not.toBeNull();
    });

    it('looks the room up once however often the busy key is pressed', async () => {
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockReturnValue(new Promise(() => undefined));
      renderHome();

      const key = screen.getByTestId(TESTIDS.homeReturnLastGameButton);
      await userEvent.click(key);
      await userEvent.click(key);
      await userEvent.click(key);

      expect(mocks.getRoom).toHaveBeenCalledOnce();
    });

    it('raises a stored room now running another game to the route boundary', async () => {
      addRecentRoom(OWNER, room('1234'));
      mocks.getRoom.mockResolvedValue(liveRoom('1234', 'avalon'));
      renderHome();

      await userEvent.click(screen.getByTestId(TESTIDS.homeReturnLastGameButton));

      await waitFor(() => expect(screen.queryByTestId(TESTIDS.homeScreenRoot)).toBeNull());
      expect(screen.queryByTestId('location')).toBeNull();
    });
  });

  describe('Join Room dialog', () => {
    it('shows the join room dialog when "进入房间" is pressed', async () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      renderHome();

      await userEvent.click(screen.getByText('进入房间'));

      expect(await screen.findByText('输入4位房间号码')).toBeInTheDocument();
    });
  });

  describe('Announcements', () => {
    it("auto-shows this version's announcement once and marks it seen on close", async () => {
      mocks.hasSeenAnnouncement.mockReturnValue(false);
      renderHome();

      expect(await screen.findByText('v2.9.0 更新内容')).toBeInTheDocument();
      expect(mocks.markAnnouncementSeen).not.toHaveBeenCalled();

      await userEvent.click(screen.getByRole('button', { name: '关闭公告' }));

      expect(mocks.markAnnouncementSeen).toHaveBeenCalledWith('v2.9.0');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('waits for auth to settle before showing the announcement', () => {
      mocks.hasSeenAnnouncement.mockReturnValue(false);
      mocks.useAuthContext.mockReturnValue({ user: null, loading: true, error: null });
      renderHome();

      expect(mocks.hasSeenAnnouncement).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('silently marks a version without an announcement as seen', async () => {
      mocks.version.APP_VERSION = 'v0.0.1';
      mocks.hasSeenAnnouncement.mockReturnValue(false);
      renderHome();

      await waitFor(() => expect(mocks.markAnnouncementSeen).toHaveBeenCalledWith('v0.0.1'));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens the announcement modal from the card', async () => {
      renderHome();

      await userEvent.click(screen.getByRole('button', { name: /公告与反馈/ }));

      expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('shows the unread reply count on the card', async () => {
      mocks.useUnreadFeedback.mockReturnValue({
        data: 3,
        isError: false,
        setUnreadFeedbackCount: vi.fn(),
      });
      renderHome();

      expect(await screen.findByText('3 条新回复')).toBeInTheDocument();
    });

    it('reports an unread-count failure on the card', async () => {
      mocks.useUnreadFeedback.mockReturnValue({
        data: undefined,
        isError: true,
        setUnreadFeedbackCount: vi.fn(),
      });
      renderHome();

      expect(await screen.findByText('回复状态读取失败')).toBeInTheDocument();
    });
  });

  describe('Ticket badge', () => {
    it('caps the ticket count at 99+', async () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      mocks.useGachaStatusQuery.mockReturnValue({ data: { normalPacks: 80, goldenPacks: 40 } });
      renderHome();

      // On the account entry and on the card-pack tile.
      expect(await screen.findAllByText('99+')).toHaveLength(2);
    });

    it('hides the badge without packs', () => {
      mocks.useAuthContext.mockReturnValue(SIGNED_IN);
      mocks.useGachaStatusQuery.mockReturnValue({ data: { normalPacks: 0, goldenPacks: 0 } });
      renderHome();

      expect(screen.queryByRole('img', { name: /个未开卡包/ })).toBeNull();
    });
  });
});
