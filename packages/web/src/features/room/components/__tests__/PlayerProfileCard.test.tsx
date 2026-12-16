/**
 * Player profile card: the unlock count opens that player's collection in the same room, and the
 * card shows the player's equipped cosmetics, with the frame and flair drawn on the avatar.
 */
import { TOTAL_UNLOCKABLE_COUNT } from '@game-judge/game-engine/product/rewards';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, useLocation } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import type { UserPublicProfile } from '@/features/account/services/accountApi';
import type { RoomProfileCardModel } from '@/features/room/model/RoomProfile';
import { apiClient } from '@/platform/http/client';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { selectedText } from '@/test-utils/select';
import { TESTIDS } from '@/testids';

import { PlayerProfileCard } from '../PlayerProfileCard';

const PROFILE: UserPublicProfile = {
  displayName: '狼王 & 好人',
  avatarFrame: 'wolfFang',
  seatFlair: 'nightSanctum',
  nameStyle: 'goldenScript',
  seatAnimation: 'throneArrival',
  level: 3,
  title: '新手',
  xp: 40,
  gamesPlayed: 9,
  unlockedItemCount: 12,
};

vi.mock('@/features/account/queries/useUserProfileQuery', () => ({
  useUserProfileQuery: () => ({ data: PROFILE, isLoading: false, isError: false }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'viewer', isAnonymous: false }, loading: false }),
}));
vi.mock('@/features/account/services/accountApi', () => ({
  fetchUserUnlocks: vi.fn(() => new Promise(() => {})),
}));
vi.mock('@/features/product/loadClientProductUi', () => {
  const unused = () => {
    throw new Error('The profile has no avatar or seat pet to resolve');
  };
  const productUi = Promise.resolve({
    getAvatarDisplayName: unused,
    getPetPresentation: unused,
  });
  return { loadClientProductUi: () => productUi };
});
const scene = vi.hoisted(() => ({
  /** The scene part that throws while it renders, as a failed stage or bitmap would. */
  failing: null as 'canvas' | 'avatar' | null,
  failure: new Error('No WebGL context could be created'),
  sceneError: vi.fn(),
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // The scene module's errors are observed; every other level still goes to the real logger.
  return {
    ...actual,
    log: {
      ...actual.log,
      extend: (module: string) =>
        module === 'Scene'
          ? { ...actual.log.extend(module), error: scene.sceneError }
          : actual.log.extend(module),
    },
  };
});

/** Stands in for the stage-drawn decorations; throws while `scene.failing` names them. */
function FakeDecorations() {
  if (scene.failing === 'avatar') throw scene.failure;
  return <span data-testid="resident-decorations" />;
}

// The scene stage needs a canvas; the previews' own tests cover it. The layer marks where it
// mounts, the tile reports its residents, and either throws while `scene.failing` names it.
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => {
    if (scene.failing === 'canvas') throw scene.failure;
    return <div data-testid="resident-scene-layer" />;
  },
  ResidentAvatarTile: ({
    residents,
    wrapDecorations,
  }: {
    residents: ResidentDecorations | null;
    wrapDecorations: (decorations: ReactNode) => ReactNode;
  }) => (
    <span
      data-testid="resident-tile"
      data-frame={residents?.frameId ?? 'none'}
      data-flair={residents?.flairId ?? 'none'}
      data-pet={residents?.petId ?? 'none'}
      data-entrance={residents?.entranceId ?? 'none'}
    >
      {residents !== null && wrapDecorations(<FakeDecorations />)}
    </span>
  ),
}));

afterEach(() => {
  scene.failing = null;
  scene.sceneError.mockReset();
});

function CurrentLocation() {
  const location = useLocation();
  return <p>{`at ${location.pathname}${location.search}`}</p>;
}

function renderCard(
  onClose: () => void,
  target: RoomProfileCardModel['target'] = {
    seat: 2,
    occupant: { kind: 'human', userId: 'user-2' },
    rosterName: '',
  },
  kickKey: RoomProfileCardModel['kickKey'] = null,
  flight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT,
  seatActionKey: RoomProfileCardModel['seatActionKey'] = kickKey?.key ?? null,
) {
  const model: RoomProfileCardModel = {
    target,
    isSelf: false,
    onClose,
    seatActionKey,
    kickKey,
    leaveKey: null,
    gameDetails:
      target.occupant.kind === 'human'
        ? { title: '瞎掰王战绩', countLabel: '本游戏局数', statsUserId: target.occupant.userId }
        : null,
  };
  const router = createMemoryRouter(
    [
      {
        path: '/room/:roomCode',
        element: (
          <PlayerProfileCard
            gameType="fibking"
            open
            onExitComplete={() => undefined}
            model={model}
            roomCode="1234"
          />
        ),
      },
      { path: '/unlocks/:roomCode', element: <CurrentLocation /> },
    ],
    { initialEntries: ['/room/1234'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
    { wrapper: keyGroupWrapper(flight) },
  );
}

it('shows a seatless human profile by name without inventing a seat', () => {
  renderCard(vi.fn(), {
    seat: null,
    occupant: { kind: 'human', userId: 'user-2' },
    rosterName: '玩家',
  });
  expect(screen.getByRole('dialog', { name: '玩家' })).toBeInTheDocument();
  expect(screen.queryByText(/号座位/)).not.toBeInTheDocument();
});

it('opens history on the room game for the selected player, not the viewer', async () => {
  const api = vi
    .spyOn(apiClient, 'json')
    .mockImplementation(async (request) => request.decode({ items: [], nextCursor: null }));
  try {
    renderCard(vi.fn());
    expect(api).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '历史对局' }));
    expect(await screen.findByText('还没有瞎掰王对局')).toBeVisible();
    expect(selectedText(screen, '选择游戏')).toBe('瞎掰王');
    expect(api).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/api/games/fibking/users/user-2/history' }),
    );
  } finally {
    api.mockRestore();
  }
});

it('closes the card and opens the player unlocks with their name', async () => {
  const onClose = vi.fn();
  renderCard(onClose);

  await userEvent.click(
    screen.getByRole('button', {
      name: `已解锁 ${PROFILE.unlockedItemCount} 件，共 ${TOTAL_UNLOCKABLE_COUNT} 件，查看收藏`,
    }),
  );

  expect(onClose).toHaveBeenCalledOnce();
  const search = new URLSearchParams({ userId: 'user-2', displayName: PROFILE.displayName });
  expect(await screen.findByText(`at /unlocks/1234?${search.toString()}`)).toBeInTheDocument();
});

it('opens as a look sheet with a corner close key', async () => {
  const onClose = vi.fn();
  renderCard(onClose);

  const dialog = screen.getByTestId(TESTIDS.playerProfileCard);
  expect(dialog).toHaveClass('bottom-sheet');
  expect(screen.getByRole('button', { name: '关闭玩家资料' })).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '关闭玩家资料' }));

  // The sheet plays its exit before it hands the close to the caller.
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('draws the equipped frame and flair on the avatar, without the seat pet or entrance', () => {
  renderCard(vi.fn());

  const tile = screen.getByTestId('resident-tile');
  expect(tile).toHaveAttribute('data-frame', 'wolfFang');
  expect(tile).toHaveAttribute('data-flair', 'nightSanctum');
  expect(tile).toHaveAttribute('data-pet', 'none');
  expect(tile).toHaveAttribute('data-entrance', 'none');
});

it('shows each equipped cosmetic by name and marks empty slots', async () => {
  renderCard(vi.fn());

  const showcase = await screen.findByTestId(TESTIDS.playerProfileEquipment);
  for (const name of ['狼牙', '永夜圣域', '金缕天书', '王座降临']) {
    expect(within(showcase).getByText(name)).toBeInTheDocument();
  }
  expect(within(showcase).getByText('史诗')).toBeInTheDocument();
  expect(within(showcase).getAllByText('神话')).toHaveLength(3);
  expect(within(showcase).getAllByText('未装备')).toHaveLength(2);
});

it('holds the card while its kick is in flight: the key is busy, nothing else closes or leaves', async () => {
  const onClose = vi.fn();
  const onKick = vi.fn(async () => undefined);
  renderCard(
    onClose,
    { seat: 2, occupant: { kind: 'human', userId: 'user-2' }, rosterName: '' },
    { key: 'kick', label: '移出座位', action: onKick },
    { inFlight: true, pendingKey: 'kick' },
  );

  const kick = screen.getByTestId(TESTIDS.playerProfileKickButton);
  expect(kick).toHaveAttribute('aria-busy', 'true');
  expect(kick).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: '关闭玩家资料' })).toBeDisabled();
  expect(
    screen.getByRole('button', {
      name: `已解锁 ${PROFILE.unlockedItemCount} 件，共 ${TOTAL_UNLOCKABLE_COUNT} 件，查看收藏`,
    }),
  ).toBeDisabled();

  await userEvent.keyboard('{Escape}');
  await userEvent.click(kick);
  kick.focus();
  expect(kick).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(onClose).not.toHaveBeenCalled();
  expect(onKick).not.toHaveBeenCalled();
  expect(screen.getByTestId(TESTIDS.playerProfileCard)).toBeInTheDocument();
});

it('offers the kick key, ready, when no command is in flight', async () => {
  const onKick = vi.fn(async () => undefined);
  renderCard(
    vi.fn(),
    { seat: 2, occupant: { kind: 'human', userId: 'user-2' }, rosterName: '' },
    { key: 'kick', label: '移出座位', action: onKick },
  );

  const kick = screen.getByTestId(TESTIDS.playerProfileKickButton);
  expect(kick).not.toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('button', { name: '关闭玩家资料' })).toBeEnabled();
  await userEvent.click(kick);
  expect(onKick).toHaveBeenCalledOnce();
});

it('holds the card through a leave snapshot that no longer contains its submit key', async () => {
  const onClose = vi.fn();
  renderCard(
    onClose,
    { seat: 2, occupant: { kind: 'human', userId: 'user-2' }, rosterName: '' },
    null,
    { inFlight: true, pendingKey: 'room-profile-leave' },
    'room-profile-leave',
  );

  expect(screen.getByRole('button', { name: '关闭玩家资料' })).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(onClose).not.toHaveBeenCalled();
});

it.each([
  ['canvas', 'profile canvas'],
  ['avatar', 'profile avatar'],
] as const)('drops the scene layer and keeps the card when its %s fails', async (failing, part) => {
  scene.failing = failing;
  renderCard(vi.fn());

  const tile = await screen.findByTestId('resident-tile');
  expect(tile).toHaveAttribute('data-frame', 'none');
  expect(tile).toHaveAttribute('data-flair', 'none');
  expect(screen.queryByTestId('resident-scene-layer')).not.toBeInTheDocument();
  expect(screen.getByText(PROFILE.displayName)).toBeInTheDocument();
  expect(scene.sceneError).toHaveBeenCalledOnce();
  expect(scene.sceneError).toHaveBeenCalledWith(
    'Room scene layer failed; its decorations are hidden',
    expect.objectContaining({
      part,
      componentStack: expect.any(String) as unknown,
    }),
    scene.failure,
  );
});
