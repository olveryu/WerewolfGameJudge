/**
 * Settings: rendering, signed-out login options, the decorated avatar, growth details and
 * appearance / unlocks entries.
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router';

import { PanelDialog } from '@/components/PanelDialog';
import type { User } from '@/contexts/AuthContext';
import type { UserStats } from '@/features/account/services/accountApi';
import { LoginOptions } from '@/features/auth/LoginDialog';
import { SettingsContent, SettingsPage } from '@/routes/settings/SettingsPage';
import { StatsPage } from '@/routes/settings/StatsPage';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import { openSelect, pickSelectOption, selectedText } from '@/test-utils/select';
import { TESTIDS } from '@/testids';

const mocks = vi.hoisted(() => ({
  auth: {
    user: null as User | null,
    loading: false,
    error: null,
    refreshUser: vi.fn(),
  },
  stats: undefined as UserStats | undefined,
  gachaStatus: undefined as { normalPacks: number; goldenPacks: number } | undefined,
  changePassword: vi.fn<(input: { oldPassword: string; newPassword: string }) => Promise<void>>(),
  updateProfile: vi.fn<(input: { displayName?: string }) => Promise<void>>(),
  showPrompt: vi.fn<(title: string, options: { onConfirm: (value: string) => void }) => void>(),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: () => mocks.auth }));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: mocks.gachaStatus }),
}));
vi.mock('@/features/account/queries/useUserStatsQuery', () => ({
  useUserStatsQuery: () => ({ data: mocks.stats }),
}));
vi.mock('@/features/account/accountMutations', () => ({
  useUpdateProfile: () => ({ mutateAsync: mocks.updateProfile, isPending: false }),
  useChangePassword: () => ({ mutateAsync: mocks.changePassword, isPending: false }),
  refreshSavedProfile: vi.fn(),
}));
vi.mock('@/features/auth/authMutations', () => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    useSignOut: mutation,
    useSignInAnonymously: mutation,
    useSignInWithEmail: mutation,
    useSignUpWithEmail: mutation,
    useForgotPassword: mutation,
    useResetPassword: mutation,
  };
});
vi.mock('@/games/clientModules', () => ({
  useActiveRoomAccount: () => ({ phase: 'idle', canSwitchAccount: true }),
}));
// Entry-image warming is covered by app/__tests__/pageEntryImages.contract.test.tsx.
vi.mock('@/features/gacha/pack/useWarmGachaPage', () => ({ useWarmGachaPage: () => {} }));
vi.mock('@/features/product/appearanceEntryImages', () => ({ useWarmAppearancePage: () => {} }));
vi.mock('@/routes/unlocks/unlocksEntryImages', () => ({ useWarmUnlocksPage: () => {} }));
vi.mock('@/games/catalog', async () => {
  const { lazy } = await import('react');
  const section = (gameType: string, displayName: string) => ({
    gameType,
    displayName,
    media: { src: `/${gameType}-square.webp`, Icon: () => null, fill: 'black' },
    banner: { src: `/${gameType}.webp`, Icon: () => null, fill: 'black' },
    isDefault: gameType === 'werewolf',
    Section: lazy(async () => ({
      default: ({ userId }: { userId: string }) => <p>{`战绩 ${gameType} ${userId}`}</p>,
    })),
  });
  const sections = [section('werewolf', '狼人杀'), section('fibking', '瞎掰王')];
  return {
    DEFAULT_GAME_ACCOUNT_STATS_GAME_TYPE: 'werewolf',
    GAME_ACCOUNT_STATS_SECTIONS: sections,
    gameAccountStatsSection: (game: string) => sections.find((item) => item.gameType === game),
  };
});
vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showPrompt: mocks.showPrompt,
}));
vi.mock('@/utils/alertPresets', () => ({
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
  showDestructiveAlert: vi.fn(),
}));
vi.mock('@/components/AppToaster', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn() }),
}));
// The scene stage needs a canvas; the previews' own tests cover it. The tile reports its residents.
vi.mock('@/features/product/components/ResidentPreview', () => ({
  ResidentSceneLayer: () => null,
  ResidentAvatarTile: ({ residents }: { residents: ResidentDecorations | null }) => (
    <span
      data-testid="resident-tile"
      data-frame={residents?.frameId ?? 'none'}
      data-flair={residents?.flairId ?? 'none'}
    />
  ),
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

async function renderSettings(initialPath = '/settings') {
  const router = createMemoryRouter(
    [
      { path: '/settings/:roomCode?', element: <SettingsPage /> },
      { path: '/settings/stats/:roomCode?', element: <StatsPage /> },
      {
        path: '/room/:roomCode',
        element: (
          <PanelDialog
            open
            title="用户设置"
            height="full"
            unsavedChanges={null}
            onClose={vi.fn()}
            footer={null}
          >
            <SettingsContent inPanel />
          </PanelDialog>
        ),
      },
      { path: '/appearance/:roomCode?', element: <CurrentLocation /> },
      { path: '/unlocks/:roomCode?', element: <CurrentLocation /> },
    ],
    { initialEntries: [initialPath] },
  );
  render(<RouterProvider router={router} />);
}

function CurrentLocation() {
  const location = useLocation();
  return <p>{`at ${location.pathname}`}</p>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.user = null;
  mocks.stats = undefined;
  mocks.gachaStatus = undefined;
});

describe('SettingsPage', () => {
  it('renders the title, account card and back button', async () => {
    await renderSettings();

    expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /账户/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回' })).toBeInTheDocument();
  });

  it('names the frame-rate choice by its row title and describes it by the row hint', async () => {
    await renderSettings();

    const frameRate = screen.getByRole('radiogroup', { name: '动画帧率' });
    expect(frameRate).toHaveAccessibleDescription('30 帧更省电');
    expect(screen.getByRole('link', { name: '音乐设置' })).toHaveAttribute(
      'href',
      '/settings/music',
    );
  });

  it('shows the login options when signed out, with a way to browse the avatars', async () => {
    await renderSettings();

    expect(screen.getByText('邮箱登录')).toBeInTheDocument();
    expect(screen.getByText('匿名登录')).toBeInTheDocument();
    expect(screen.getByText('注册或绑定邮箱后，游玩积累成长，收集头像和装扮')).toBeInTheDocument();
    expect(screen.getByText('注册后可设置昵称和自定义头像')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '浏览全部头像 ›' }));

    expect(await screen.findByText('at /appearance')).toBeInTheDocument();
  });

  it('shows the unlock teaser to anonymous users, linking to the appearance page', async () => {
    mocks.auth.user = { ...REGISTERED_USER, email: null, displayName: null, isAnonymous: true };
    await renderSettings();

    expect(screen.getByText('注册或绑定邮箱后，游玩积累成长，收集头像和装扮')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '更换头像与装扮' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: '浏览全部头像 ›' }));

    expect(await screen.findByText('at /appearance')).toBeInTheDocument();
  });

  it('explains the benefits of binding to an anonymous player', () => {
    mocks.auth.user = { ...REGISTERED_USER, email: null, displayName: null, isAnonymous: true };
    render(
      <LoginOptions
        binding
        emailSignUpKey={{ onClick: vi.fn() }}
        emailSignInKey={{ onClick: vi.fn() }}
        offerAnonymous
        onBrowseAvatars={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: '绑定邮箱' })).toHaveAccessibleDescription(
      '绑定后可累计成长与战绩',
    );
    expect(screen.queryByText('匿名登录')).not.toBeInTheDocument();
  });

  it('opens game-owned statistics from the registered account, separately from unlocks', async () => {
    mocks.auth.user = REGISTERED_USER;
    mocks.stats = { xp: 30, level: 2, gamesPlayed: 7, unlockedItems: [] };
    await renderSettings();

    expect(screen.getByText('Lv.2')).toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: '经验进度' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /解锁一览 \d+ \/ \d+/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '累计统计' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: '我的战绩 7 局' }));
    expect(await screen.findByText('战绩 werewolf user-1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '我的战绩' })).toBeVisible();
    expect(selectedText(screen, '选择游戏')).toBe('狼人杀');
    const games = await openSelect(screen, '选择游戏');
    expect(within(games).getByRole('option', { selected: true })).toHaveTextContent('狼人杀');
  });

  it('switches the selected game statistics without mounting other panels', async () => {
    mocks.auth.user = REGISTERED_USER;
    mocks.stats = { xp: 30, level: 2, gamesPlayed: 7, unlockedItems: [] };
    await renderSettings('/settings/stats');
    await pickSelectOption(screen, '选择游戏', '瞎掰王');

    expect(await screen.findByText('战绩 fibking user-1')).toBeInTheDocument();
    expect(screen.queryByText('战绩 werewolf user-1')).toBeNull();
    expect(selectedText(screen, '选择游戏')).toBe('瞎掰王');
    expect(
      screen.getByTestId(TESTIDS.settingsStatsGameSelect).querySelector('img'),
    ).toHaveAttribute('src', '/fibking.webp');
  });

  it('links the avatar, the wardrobe entry and the unlocks row, staying in the room', async () => {
    mocks.auth.user = REGISTERED_USER;
    mocks.stats = { xp: 30, level: 2, gamesPlayed: 7, unlockedItems: [] };
    await renderSettings('/settings/1234');

    expect(screen.getByRole('link', { name: '更换头像' })).toHaveAttribute(
      'href',
      '/appearance/1234',
    );
    expect(screen.getByRole('link', { name: '更换头像与装扮' })).toHaveAttribute(
      'href',
      '/appearance/1234',
    );
    expect(screen.queryByRole('link', { name: '音乐设置' })).toBeNull();
    expect(screen.getByRole('link', { name: /我的战绩/ })).toHaveAttribute(
      'href',
      '/settings/stats/1234',
    );
    await userEvent.click(await screen.findByRole('link', { name: /^解锁一览/ }));

    expect(await screen.findByText('at /unlocks/1234')).toBeInTheDocument();
  });

  it('keeps room settings mounted beneath the records subpage without exposing music', async () => {
    mocks.auth.user = REGISTERED_USER;
    await renderSettings('/room/1234');
    const entry = await screen.findByRole('button', { name: '我的战绩' });
    expect(screen.queryByText('音乐设置')).toBeNull();
    await userEvent.click(entry);
    expect(await screen.findByText('战绩 werewolf user-1')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByRole('button', { name: '我的战绩' })).toBe(entry);
  });

  it('returns a guest following a records link to settings without rendering statistics', async () => {
    mocks.auth.user = { ...REGISTERED_USER, isAnonymous: true, email: null };
    await renderSettings('/settings/stats');
    expect(await screen.findByRole('heading', { name: '设置' })).toBeVisible();
    expect(screen.queryByText('我的战绩')).toBeNull();
    expect(screen.queryByRole('tab', { name: '历史对局' })).toBeNull();
  });

  it('draws the equipped frame and flair on the avatar', async () => {
    mocks.auth.user = { ...REGISTERED_USER, avatarFrame: 'wolfFang', seatFlair: 'nightSanctum' };
    await renderSettings();

    const tile = within(screen.getByRole('link', { name: '更换头像' })).getByTestId(
      'resident-tile',
    );
    expect(tile).toHaveAttribute('data-frame', 'wolfFang');
    expect(tile).toHaveAttribute('data-flair', 'nightSanctum');
  });

  it('invites a registered user without a name to set one', async () => {
    mocks.auth.user = { ...REGISTERED_USER, displayName: null };
    await renderSettings();

    expect(screen.getByRole('button', { name: '点击设置名字' })).toBeInTheDocument();
  });

  it('links the gacha entry with the unopened-pack badge, capped at 99+', async () => {
    mocks.auth.user = REGISTERED_USER;
    mocks.gachaStatus = { normalPacks: 95, goldenPacks: 7 };
    await renderSettings('/settings/1234');

    const gachaEntry = screen.getByRole('link', { name: /^卡包/ });
    expect(gachaEntry).toHaveAttribute('href', '/gacha/1234');
    expect(gachaEntry).toHaveTextContent('99+');
  });

  it('lists the account actions as rows and opens the password form in place', async () => {
    mocks.auth.user = REGISTERED_USER;
    await renderSettings();

    expect(screen.getByRole('button', { name: '切换账号' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登出' })).toHaveAttribute('data-tone', 'danger');
    await userEvent.click(screen.getByRole('button', { name: '修改密码' }));

    expect(screen.getByPlaceholderText('旧密码')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '切换账号' })).toBeNull();
    expect(screen.queryByRole('button', { name: '登出' })).toBeNull();
  });

  it('freezes the password fields while the change runs and frees them when it fails', async () => {
    mocks.auth.user = REGISTERED_USER;
    let fail: () => void = () => {
      throw new Error('the change has not been sent');
    };
    mocks.changePassword.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('旧密码不正确'));
      }),
    );
    await renderSettings();
    await userEvent.click(screen.getByRole('button', { name: '修改密码' }));
    await userEvent.type(screen.getByPlaceholderText('旧密码'), 'old-secret');
    await userEvent.type(screen.getByPlaceholderText('新密码（至少 6 位）'), 'new-secret');
    await userEvent.type(screen.getByPlaceholderText('确认新密码'), 'new-secret');

    await userEvent.click(screen.getByRole('button', { name: '确认修改' }));

    expect(mocks.changePassword).toHaveBeenCalledOnce();
    expect(screen.getByRole('group', { name: '修改密码' })).toBeDisabled();
    expect(screen.getByPlaceholderText('新密码（至少 6 位）')).toBeDisabled();
    expect(screen.getByRole('button', { name: '确认修改' })).toHaveAttribute('aria-busy', 'true');

    await act(async () => fail());
    expect(screen.getByPlaceholderText('新密码（至少 6 位）')).toBeEnabled();
    expect(screen.getByText('旧密码不正确')).toBeInTheDocument();
  });

  it('keeps 取消 with the form while the change runs, so a failure is shown in the form', async () => {
    mocks.auth.user = REGISTERED_USER;
    let fail: () => void = () => {
      throw new Error('the change has not been sent');
    };
    mocks.changePassword.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('旧密码不正确'));
      }),
    );
    await renderSettings();
    await userEvent.click(screen.getByRole('button', { name: '修改密码' }));
    await userEvent.type(screen.getByPlaceholderText('旧密码'), 'old-secret');
    await userEvent.type(screen.getByPlaceholderText('新密码（至少 6 位）'), 'new-secret');
    await userEvent.type(screen.getByPlaceholderText('确认新密码'), 'new-secret');
    await userEvent.click(screen.getByRole('button', { name: '确认修改' }));

    const cancel = screen.getByRole('button', { name: '取消' });
    expect(screen.getByRole('group', { name: '取消修改密码' })).toBeDisabled();
    expect(cancel).toBeDisabled();
    await userEvent.click(cancel);
    expect(screen.getByPlaceholderText('旧密码')).toBeInTheDocument();

    await act(async () => fail());
    expect(screen.getByText('旧密码不正确')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeEnabled();
  });

  it('asks for the name first and runs the save on the name key only once it is answered', async () => {
    mocks.auth.user = REGISTERED_USER;
    let finish: () => void = () => {
      throw new Error('the name has not been sent');
    };
    mocks.updateProfile.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    await renderSettings();
    const nameKey = screen.getByRole('button', { name: /狼王/ });

    await userEvent.click(nameKey);
    expect(mocks.showPrompt).toHaveBeenCalledOnce();
    // Asking is not work: the key is idle until the question is answered.
    expect(nameKey).not.toHaveAttribute('aria-busy');
    expect(mocks.updateProfile).not.toHaveBeenCalled();

    const [, prompt] = mocks.showPrompt.mock.calls[0] ?? [];
    if (prompt === undefined) throw new Error('the name key asked nothing');
    act(() => prompt.onConfirm(' 新名字 '));
    expect(mocks.updateProfile).toHaveBeenCalledExactlyOnceWith({ displayName: '新名字' });
    expect(nameKey).toHaveAttribute('aria-busy', 'true');

    await act(async () => finish());
    expect(nameKey).not.toHaveAttribute('aria-busy');
  });

  it('hides the gacha entry from anonymous users', async () => {
    mocks.auth.user = { ...REGISTERED_USER, email: null, displayName: null, isAnonymous: true };
    mocks.gachaStatus = { normalPacks: 3, goldenPacks: 0 };
    await renderSettings();

    expect(screen.queryByRole('link', { name: /^卡包/ })).toBeNull();
  });
});
