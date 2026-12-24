/** Appearance: equipping a draft, the guest pitch and the collection load error. */
import {
  FRAME_IDS,
  NAME_STYLE_IDS,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { toast } from '@/components/AppToaster';
import type { User } from '@/contexts/AuthContext';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import { NAME_STYLE_NAMES } from '@/features/product/model/cosmeticNames';
import { AppearancePage } from '@/routes/appearance/AppearancePage';
import { TESTIDS } from '@/testids';

const mocks = vi.hoisted(() => ({
  auth: { user: null as User | null, loading: false, refreshUser: vi.fn() },
  stats: {
    data: undefined as { unlockedItems: readonly string[] } | undefined,
    isError: false,
    isFetching: false,
    refetch: vi.fn(() => Promise.resolve()),
  },
  updateProfile: vi.fn(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: () => mocks.auth }));
vi.mock('@/features/account/queries/useUserStatsQuery', () => ({
  useUserStatsQuery: () => mocks.stats,
}));
vi.mock('@/features/account/accountMutations', () => ({
  useUpdateProfile: () => ({ mutateAsync: mocks.updateProfile, isPending: false }),
  useUploadAvatar: () => ({ mutateAsync: vi.fn(), isPending: false }),
  refreshSavedProfile: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/games/clientModules', () => ({
  useActiveRoomAccount: () => ({ phase: 'idle', canSwitchAccount: true }),
}));
// The scene stage needs a canvas; the previews' own tests cover it.
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: () => <span data-testid="resident-tile" />,
}));
// Stills load their SVG and baked images; RewardStill's own tests cover them.
vi.mock('@/features/product/components/RewardStill', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/product/components/RewardStill')>()),
  RewardStill: ({ reward }: { reward: { kind: string; id: string } }) => (
    <span data-testid="reward-still" data-reward={`${reward.kind}:${reward.id}`} />
  ),
}));
vi.mock('@/components/AppToaster', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), info: vi.fn() }),
}));

const REGISTERED_USER: User = {
  id: 'user-1',
  email: 'a@b.c',
  displayName: '狼王',
  avatarUrl: null,
  customAvatarUrl: null,
  avatarFrame: null,
  seatFlair: null,
  nameStyle: null,
  equippedEffect: null,
  seatAnimation: null,
  isAnonymous: false,
};
const UNLOCKED_NAME_STYLE = NAME_STYLE_IDS[0];

/** Renders inside an awaited `act` so the editor's `use()` of the product UI settles. */
async function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/appearance/:roomCode?', element: <AppearancePage /> },
      { path: '/settings/:roomCode?', element: <p>设置页</p> },
    ],
    { initialEntries: [path] },
  );
  // eslint-disable-next-line testing-library/no-unnecessary-act -- the sync act inside render leaves the use() retry unflushed; only an async act settles it.
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  return router;
}

beforeAll(async () => {
  // Load the game product UI modules once so the page does not wait on a cold import.
  await loadClientProductUi();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.user = REGISTERED_USER;
  mocks.stats = {
    data: undefined,
    isError: false,
    isFetching: false,
    refetch: vi.fn(() => Promise.resolve()),
  };
  mocks.updateProfile.mockResolvedValue(undefined);
});

describe('AppearancePage', () => {
  it.each([
    ['框', 'frame', FRAME_IDS],
    ['装饰', 'seatFlair', SEAT_FLAIR_IDS],
    ['入座', 'seatAnimation', SEAT_ANIMATION_IDS],
  ] as const)('shows every %s cell as its still inside the grid', async (tab, kind, ids) => {
    mocks.stats.data = { unlockedItems: [] };
    await renderAt('/appearance');
    await userEvent.click(await screen.findByRole('tab', { name: tab }));
    const grid = within(screen.getByTestId(TESTIDS.appearancePanel));
    const stills = grid.getAllByTestId('reward-still').map((still) => still.dataset.reward);
    expect(stills).toHaveLength(ids.length);
    expect(new Set(stills)).toEqual(new Set(ids.map((id) => `${kind}:${id}`)));
  });

  it('equips a selected name style through the account API and returns to settings', async () => {
    mocks.stats.data = { unlockedItems: [UNLOCKED_NAME_STYLE] };
    const router = await renderAt('/appearance/1234');

    expect(await screen.findByRole('button', { name: '未做更改' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(screen.getByRole('tab', { name: '名字' }));
    expect(screen.queryByRole('group', { name: '已装备形象' })).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: NAME_STYLE_NAMES[UNLOCKED_NAME_STYLE] }),
    );
    expect(screen.getByRole('group', { name: '已装备形象' })).toBeInTheDocument();
    expect(screen.getByText(/试戴中/)).toBeInTheDocument();
    expect(screen.getByText('已选')).toBeInTheDocument();
    expect(screen.getByText('有未保存的更改')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '确认使用' }));

    expect(mocks.updateProfile).toHaveBeenCalledWith({ nameStyle: UNLOCKED_NAME_STYLE });
    expect(toast.success).toHaveBeenCalledWith('形象已更新');
    expect(router.state.location.pathname).toBe('/settings/1234');
  });

  it('freezes the picks while 确认使用 runs and frees them when it fails', async () => {
    mocks.stats.data = { unlockedItems: [UNLOCKED_NAME_STYLE] };
    let fail: () => void = () => {
      throw new Error('the profile has not been updated');
    };
    mocks.updateProfile.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('网络错误'));
      }),
    );
    await renderAt('/appearance/1234');
    await userEvent.click(await screen.findByRole('tab', { name: '名字' }));
    const pick = () => screen.getByRole('button', { name: NAME_STYLE_NAMES[UNLOCKED_NAME_STYLE] });
    await userEvent.click(pick());

    await userEvent.click(screen.getByRole('button', { name: '确认使用' }));

    expect(mocks.updateProfile).toHaveBeenCalledOnce();
    expect(screen.getByRole('group', { name: '外观选择' })).toBeDisabled();
    expect(pick()).toBeDisabled();

    await act(async () => fail());
    expect(screen.getByRole('group', { name: '外观选择' })).toBeEnabled();
    expect(pick()).toBeEnabled();
  });

  it('shows guests the register pitch instead of the upload', async () => {
    mocks.auth.user = null;
    const router = await renderAt('/appearance');

    expect(await screen.findByText('注册或绑定邮箱后可上传')).toBeInTheDocument();
    expect(screen.getByText('注册账号，打造专属形象')).toBeInTheDocument();
    expect(screen.getByText('收集并使用头像')).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.appearanceAvatarInput)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '立即注册' }));

    expect(router.state.location.pathname).toBe('/settings');
  });

  it('offers email binding to anonymous players without promising all avatars', async () => {
    mocks.auth.user = { ...REGISTERED_USER, email: null, isAnonymous: true };
    await renderAt('/appearance');

    expect(await screen.findByText('绑定邮箱，打造专属形象')).toBeInTheDocument();
    expect(screen.getByText('收集并使用头像')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '立即绑定' })).toBeInTheDocument();
  });

  it('offers a retry when the collection fails to load', async () => {
    mocks.stats.isError = true;
    await renderAt('/appearance');

    expect(screen.getByRole('alert')).toHaveTextContent('藏品加载失败');
    await userEvent.click(screen.getByRole('button', { name: '重试' }));

    expect(mocks.stats.refetch).toHaveBeenCalledTimes(1);
  });

  it('opens the file picker from the upload cell of the avatar grid', async () => {
    mocks.stats.data = { unlockedItems: [] };
    await renderAt('/appearance');
    const openPicker = vi.spyOn(HTMLInputElement.prototype, 'click');

    await userEvent.click(await screen.findByRole('button', { name: '上传自定义头像' }));

    expect(openPicker).toHaveBeenCalledTimes(1);
    expect(openPicker.mock.contexts[0]).toBe(screen.getByTestId(TESTIDS.appearanceAvatarInput));
    openPicker.mockRestore();
  });
});
