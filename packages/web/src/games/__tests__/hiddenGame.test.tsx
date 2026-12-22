import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';

import { PlayerStats } from '@/features/account/PlayerStats';
import type { UserPublicProfile } from '@/features/account/services/accountApi';
import { GAME_PICKER_TIERS, gamePickerOptions } from '@/features/navigation/model/gamePicker';
import { PlayerProfileCard } from '@/features/room/components/PlayerProfileCard';
import type { RoomProfileSelection } from '@/features/room/controllers/useRoomProfileController';
import type { GameRoomScreenProps } from '@/features/room/model/RoomUiModule';
import { ClientGameModulesProvider } from '@/games/clientModules';
import { useGameProfileDetails } from '@/games/model/useGameProfileDetails';
import { HomePage } from '@/routes/home/HomePage';
import { RoomPage } from '@/routes/room/RoomPage';
import { CFRoomDirectoryService } from '@/services/cloudflare/CFRoomDirectoryService';
import { AudioService } from '@/services/infra/AudioService';
import { requestSpecAt, respondWithJson, spyOnApiJson } from '@/test-utils/apiClient';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { sectionByHeading } from '@/test-utils/sectionByHeading';
import { openSelect, selectedText } from '@/test-utils/select';
import { TESTIDS } from '@/testids';

import {
  GAME_ACCOUNT_STATS_SECTIONS,
  GAME_MODE_OPTIONS,
  GAME_ROLE_PORTRAITS,
  gameDisplayName,
  loadClientGameAudioPreviews,
} from '../catalog';

vi.mock('@game-judge/game-engine/games/registry', async (importOriginal) => {
  const { GAME_REGISTRY } =
    await importOriginal<typeof import('@game-judge/game-engine/games/registry')>();
  return {
    GAME_REGISTRY: {
      ...GAME_REGISTRY,
      avalon: { ...GAME_REGISTRY.avalon, isProduction: false },
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'viewer', displayName: '我', avatarUrl: null, isAnonymous: false },
    loading: false,
    error: null,
  }),
}));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({
    roomDirectory: new CFRoomDirectoryService(),
    loadAudioService: async () => new AudioService(),
    loadRoomLinks: async () => ({ create: vi.fn(), releaseOutside: vi.fn() }),
  }),
}));
vi.mock('@/features/home/services/announcementReceiptStore', () => ({
  hasSeenAnnouncement: () => true,
}));
vi.mock('@/features/feedback/queries/useUnreadFeedback', () => ({ useUnreadFeedback: () => ({}) }));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({ useGachaStatusQuery: () => ({}) }));
vi.mock('@/features/gacha/pack/useWarmGachaPage', () => ({ useWarmGachaPage: vi.fn() }));
vi.mock('@/features/account/queries/useUserProfileQuery', () => ({
  useUserProfileQuery: () => ({
    data: {
      displayName: '小林',
      level: 1,
      xp: 0,
      unlockedItemCount: 0,
      avatarFrame: 'wolfFang',
      seatFlair: 'nightSanctum',
      nameStyle: 'goldenScript',
      seatAnimation: 'throneArrival',
      gamesPlayed: 1,
      title: '新手',
    } satisfies UserPublicProfile,
  }),
}));
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: () => null,
}));

// Replace only the live table with a human selection after the actual room module resolves.
vi.mock('@/games/avalon/room/AvalonRoomScreen', () => ({
  AvalonRoomScreen({ room }: GameRoomScreenProps<'avalon'>) {
    const selection: RoomProfileSelection = {
      target: { seat: 0, occupant: { kind: 'human', userId: 'target' }, rosterName: '小林' },
      isSelf: false,
      seatActionKey: null,
      kickKey: null,
      leaveKey: null,
    };
    const gameDetails = useGameProfileDetails(selection, '阿瓦隆战绩', '本游戏局数');
    return (
      <PlayerProfileCard
        open
        roomCode={room.roomCode}
        gameType={room.gameType}
        model={{ ...selection, gameDetails, onClose: vi.fn() }}
        onExitComplete={vi.fn()}
      />
    );
  },
}));

afterEach(() => vi.restoreAllMocks());

it('keeps a hidden game addressable without advertising it on player surfaces', async () => {
  expect(gameDisplayName('avalon')).toBe('阿瓦隆');
  expect(GAME_MODE_OPTIONS.some((option) => option.gameType === 'avalon')).toBe(false);
  for (const purpose of ['create', 'guide'] as const) {
    const games = GAME_PICKER_TIERS.flatMap((tier) => gamePickerOptions(purpose, tier));
    expect(games.map((game) => game.gameType)).not.toContain('avalon');
  }
  expect(GAME_ACCOUNT_STATS_SECTIONS.some((section) => section.gameType === 'avalon')).toBe(false);
  expect(
    GAME_ROLE_PORTRAITS.some((portrait) => portrait.displayName === gameDisplayName('avalon')),
  ).toBe(false);
  const previews = await loadClientGameAudioPreviews(new AudioService());
  expect(previews.map((preview) => preview.gameType)).toEqual(['werewolf']);
});

it('keeps the settings picker public and switches between production games', async () => {
  const api = spyOnApiJson();
  respondWithJson(api, { items: [], nextCursor: null });
  respondWithJson(api, { items: [], nextCursor: null });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PlayerStats heading="战绩" userId="viewer" initialTab="history" />
    </QueryClientProvider>,
  );
  await screen.findByText('还没有狼人杀对局');
  const list = within(await openSelect(screen, '选择游戏'));
  expect(list.queryByRole('option', { name: '阿瓦隆' })).toBeNull();
  await userEvent.click(list.getByRole('option', { name: '瞎掰王' }));
  await screen.findByText('还没有瞎掰王对局');
  expect(selectedText(screen, '选择游戏')).toBe('瞎掰王');
  expect(api.mock.calls.map(([request]) => request.path)).toEqual([
    '/api/games/werewolf/users/viewer/history',
    '/api/games/fibking/users/viewer/history',
  ]);
});

it('resolves a hidden room by code and keeps human history, detail and totals on that game', async () => {
  const api = spyOnApiJson();
  respondWithJson(api, {
    room: {
      roomCode: '5678',
      roomId: 'room-5678',
      hostUserId: 'host',
      gameType: 'avalon',
      createdAt: '2026-07-10T12:00:00.000Z',
    },
  });
  const match = { matchId: 'first/1', completedAt: 1797377882000, practice: false };
  const seat = {
    role: 'merlin',
    seat: 0,
    team: 'good',
    score: null,
    outcome: 'win',
    details: null,
  };
  respondWithJson(api, { items: [{ ...match, ...seat, playerCount: 5 }], nextCursor: null });
  respondWithJson(api, {
    ...match,
    roomCode: '1234',
    players: ['merlin', 'percival', 'loyalServant', 'assassin', 'morgana'].map((role, index) => ({
      ...seat,
      role,
      seat: index,
      team: index < 3 ? 'good' : 'evil',
      outcome: index < 3 ? 'win' : 'loss',
      displayName: index === 0 ? '小林' : null,
      avatarUrl: null,
      isTarget: index === 0,
      isSelf: false,
    })),
  });
  respondWithJson(api, {
    gameType: 'avalon',
    gamesPlayed: 1,
    roles: [{ role: 'merlin', gamesPlayed: 1, wins: 1 }],
  });
  const user = userEvent.setup();
  const router = createMemoryRouter([
    { path: '/', Component: HomePage },
    {
      element: <Outlet context={{ roomId: null, bind: vi.fn() }} />,
      children: [{ path: '/room/:roomCode', Component: RoomPage }],
    },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ClientGameModulesProvider>
        <RouterProvider router={router} />
      </ClientGameModulesProvider>
    </QueryClientProvider>,
    { wrapper: keyGroupWrapper() },
  );
  await user.click(screen.getByTestId(TESTIDS.homeEnterRoomButton));
  for (const digit of '5678') await user.click(await screen.findByTestId(TESTIDS.numpadKey(digit)));
  await user.click(screen.getByTestId(TESTIDS.joinRoomSubmitButton));
  const history = await screen.findByRole('button', { name: '历史对局' });
  expect(requestSpecAt(api, 0)).toMatchObject({ path: '/room/get', body: { roomCode: '5678' } });
  expect(api).toHaveBeenCalledTimes(1);
  await user.click(history);
  const row = await screen.findByRole('button', { name: /梅林.*好人/ });
  expect(screen.getByText('阿瓦隆')).toBeVisible();
  expect(screen.queryByTestId(TESTIDS.settingsStatsGameSelect)).toBeNull();
  await user.click(row);
  expect(await screen.findByRole('heading', { name: '好人获胜' })).toBeVisible();
  expect(screen.getByTestId(TESTIDS.matchHistoryTile(0))).toHaveTextContent('小林梅林');
  await user.click(screen.getByRole('button', { name: '返回' }));
  await user.click(await screen.findByRole('tab', { name: '累计统计' }));
  await screen.findByRole('heading', { name: '阵营胜率' });
  const factions = sectionByHeading(screen, { name: '阵营胜率' });
  expect(within(factions).getByText('1胜/1局')).toBeVisible();
  expect(api.mock.calls.slice(1).map(([request]) => request.path)).toEqual([
    '/api/games/avalon/users/target/history',
    '/api/games/avalon/users/target/history/first%2F1',
    '/api/games/avalon/users/target/stats',
  ]);
});
