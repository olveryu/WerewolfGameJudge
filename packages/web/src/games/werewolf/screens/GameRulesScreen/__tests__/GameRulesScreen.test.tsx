/**
 * GameRulesScreen: remembered rules persist on toggle (plague never does), every edit reaches
 * the flow, and the final button creates or saves with the board's roles + rules.
 */
import type {
  GameRuleOverrides,
  RoleId,
  WerewolfPublicCommand,
  WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus, WEREWOLF_RULES_SCHEMA } from '@game-judge/game-engine/games/werewolf/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { Mock } from 'vitest';

import { PanelDialog } from '@/components/PanelDialog';
import { useAuthContext } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServiceContext';
import type { RoomCreationRequest, RoomRecord } from '@/features/room/model/RoomDirectory';
import { getRememberedGameConfig } from '@/features/settings/rememberedGameConfigs';
import type { WerewolfRulesParams } from '@/games/werewolf/navigation/types';
import { GameRulesScreen } from '@/games/werewolf/screens/GameRulesScreen/GameRulesScreen';
import { storage } from '@/platform/storage/localStorage';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';
import {
  createFakeRoomLink,
  idleLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { buildWerewolfTestView } from '@/test-utils/werewolfState';
import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert } from '@/utils/alert';
import { showErrorToast } from '@/utils/alertPresets';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/contexts/ServiceContext', () => ({ useServices: vi.fn() }));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
}));

const ROLES: readonly RoleId[] = ['wolf', 'seer', 'villager'];

const createRoom: Mock<(request: RoomCreationRequest) => Promise<RoomRecord>> = vi.fn();

function createSession() {
  return createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
    idleLinkSnapshot<WerewolfView>(),
    () => Promise.resolve(successfulRoomCommand(buildWerewolfTestView())),
  );
}

function renderRules(
  params: WerewolfRulesParams,
  session = createSession(),
  dialog?: { readonly onBack: () => void; readonly onSaved: () => void },
) {
  const onRulesChange = vi.fn<(rules: GameRuleOverrides) => void>();
  const router = createMemoryRouter([
    { path: '/room/:roomCode', element: <p>room</p> },
    {
      path: '/',
      element:
        dialog === undefined ? (
          <GameRulesScreen session={session} params={params} onRulesChange={onRulesChange} />
        ) : (
          // In a room the rules step is a subpage pushed in the settings panel.
          <PanelDialog
            open
            title="房间设置"
            height="full"
            unsavedChanges={null}
            onClose={vi.fn()}
            footer={null}
          >
            <GameRulesScreen
              session={session}
              params={params}
              onRulesChange={onRulesChange}
              dialog={dialog}
            />
          </PanelDialog>
        ),
    },
  ]);
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { onRulesChange, router, session };
}

function ruleSwitch(rule: keyof GameRuleOverrides): HTMLElement {
  return screen.getByTestId(TESTIDS.gameRuleSwitch(rule));
}

function clearAlert(): void {
  const alert = alertStore.getSnapshot();
  if (alert !== null) dismissAlert(alert.generation);
}

afterEach(clearAlert);

beforeEach(() => {
  clearAlert();
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'test-uid' },
  } as ReturnType<typeof useAuthContext>);
  (useServices as Mock).mockReturnValue({ roomCreator: { createRoom } });
  createRoom.mockResolvedValue({
    roomCode: '7777',
    roomId: 'room-id-7777',
    gameType: 'werewolf',
    hostUserId: 'test-uid',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  });
});

describe('GameRulesScreen', () => {
  it('counts the seated players of a board, not its bottom cards', () => {
    const thiefBoard: readonly RoleId[] = ['thief', 'wolf', 'wolf', 'seer', 'villager', 'villager'];
    renderRules({ roles: thiefBoard, rules: {} });

    expect(screen.getByText('板子 4 人')).toBeInTheDocument();
  });

  it('remembers sheriff and witch toggles immediately but never plague mode', async () => {
    const { onRulesChange } = renderRules({
      roles: ROLES,
      rules: { isSheriffElectionEnabled: true },
    });

    fireEvent.click(ruleSwitch('isSheriffElectionEnabled'));
    fireEvent.click(ruleSwitch('witchCanSelfHeal'));
    expect(getRememberedGameConfig('werewolf', WEREWOLF_RULES_SCHEMA)).toEqual({
      isSheriffElectionEnabled: false,
      witchCanSelfHeal: true,
    });

    fireEvent.click(ruleSwitch('isPlagueMode'));
    const alert = alertStore.getSnapshot();
    expect(alert?.title).toBe('开启黑死病模式？');
    if (alert?.body.kind !== 'keys' || alert.body.keys.kind !== 'confirm') {
      throw new Error('Missing plague confirmation');
    }
    const { confirm } = alert.body.keys;
    expect(confirm.label).toBe('开启');
    void confirm.onPress();

    await waitFor(() => expect(ruleSwitch('isPlagueMode')).toBeChecked());
    expect(getRememberedGameConfig('werewolf', WEREWOLF_RULES_SCHEMA)).toEqual({
      isSheriffElectionEnabled: false,
      witchCanSelfHeal: true,
    });
    expect(onRulesChange).toHaveBeenLastCalledWith({
      isSheriffElectionEnabled: false,
      witchCanSelfHeal: true,
      isPlagueMode: true,
    });
  });

  it('keeps the room toggle and reports when the preference cannot be stored', async () => {
    const error = new Error('Storage disabled');
    error.name = 'SecurityError';
    vi.spyOn(storage, 'set').mockImplementationOnce(() => {
      throw error;
    });
    const { onRulesChange } = renderRules({
      roles: ROLES,
      rules: { isSheriffElectionEnabled: true },
    });

    fireEvent.click(ruleSwitch('isSheriffElectionEnabled'));

    // Only next room's default is lost: this room keeps the host's choice.
    await waitFor(() =>
      expect(showErrorToast).toHaveBeenCalledWith('保存设置偏好失败', expect.any(String)),
    );
    expect(ruleSwitch('isSheriffElectionEnabled')).not.toBeChecked();
    expect(onRulesChange).toHaveBeenLastCalledWith({ isSheriffElectionEnabled: false });
    expect(
      getRememberedGameConfig('werewolf', WEREWOLF_RULES_SCHEMA).isSheriffElectionEnabled,
    ).toBe(true);
  });

  it('creates the room with the configured roles and rules, then enters it', async () => {
    const { router } = renderRules({ roles: ROLES, rules: { isSheriffElectionEnabled: true } });
    fireEvent.click(ruleSwitch('isSheriffElectionEnabled'));

    fireEvent.click(screen.getByTestId(TESTIDS.gameRulesSubmitButton));

    await waitFor(() => expect(router.state.location.pathname).toBe('/room/7777'));
    expect(router.state.location.state).toEqual({ roomId: 'room-id-7777', entryReason: 'created' });
    expect(createRoom).toHaveBeenCalledWith({
      expectedHostUserId: 'test-uid',
      gameType: 'werewolf',
      config: { templateRoles: ROLES, rules: { isSheriffElectionEnabled: false } },
    });
  });

  it('does not leave the flow when room creation fails', async () => {
    createRoom.mockRejectedValueOnce(new Error('服务未配置'));
    const { router } = renderRules({ roles: ROLES, rules: {} });

    fireEvent.click(screen.getByTestId(TESTIDS.gameRulesSubmitButton));

    await waitFor(() =>
      expect(showErrorToast).toHaveBeenCalledWith('创建房间失败', expect.any(String)),
    );
    expect(router.state.location.pathname).toBe('/');
  });

  it('freezes the rules while the room is created and frees them when creation fails', async () => {
    let fail: () => void = () => {
      throw new Error('the room has not been requested');
    };
    createRoom.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('服务未配置'));
      }),
    );
    renderRules({ roles: ROLES, rules: {} });
    expect(screen.getByRole('group', { name: '规则设置' })).toBeEnabled();

    fireEvent.click(screen.getByTestId(TESTIDS.gameRulesSubmitButton));

    await waitFor(() => expect(createRoom).toHaveBeenCalledOnce());
    expect(screen.getByRole('group', { name: '规则设置' })).toBeDisabled();
    expect(ruleSwitch('witchCanSelfHeal')).toBeDisabled();
    expect(screen.getByTestId(TESTIDS.gameRulesSubmitButton)).toHaveAttribute('aria-busy', 'true');

    await act(async () => fail());
    await waitFor(() => expect(ruleSwitch('witchCanSelfHeal')).toBeEnabled());
  });

  it('saves an edited board through the session and returns to the room', async () => {
    const state = buildWerewolfTestView({ roomCode: '2468', hostUserId: 'test-uid' });
    const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
      readyLinkSnapshot(
        testIdentity('werewolf', { roomCode: '2468', hostUserId: 'test-uid' }),
        createRoomSnapshot(state, 1),
      ),
      () => Promise.resolve(successfulRoomCommand(state)),
    );
    const { router } = renderRules({ roles: ROLES, rules: {}, existingRoomCode: '2468' }, session);

    expect(screen.getByTestId(TESTIDS.gameRulesSubmitButton)).toHaveTextContent('保存配置');
    fireEvent.click(screen.getByTestId(TESTIDS.gameRulesSubmitButton));

    await waitFor(() => expect(router.state.location.pathname).toBe('/room/2468'));
    expect(session.dispatch.mock.calls[0]?.[0]).toEqual({
      type: 'werewolf.config.update',
      templateRoles: ROLES,
      rules: undefined,
    });
    expect(createRoom).not.toHaveBeenCalled();
  });

  it('keeps an edited settings dialog open and blocks saving after the game starts', () => {
    const state = buildWerewolfTestView({ roomCode: '2468', hostUserId: 'test-uid' });
    const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
      readyLinkSnapshot(
        testIdentity('werewolf', { roomCode: '2468', hostUserId: 'test-uid' }),
        createRoomSnapshot(state, 1),
      ),
    );
    const dialog = { onBack: vi.fn(), onSaved: vi.fn() };
    renderRules({ roles: ROLES, rules: {}, existingRoomCode: '2468' }, session, dialog);
    fireEvent.click(ruleSwitch('witchCanSelfHeal'));

    act(() =>
      session.publishRoom(createRoomSnapshot({ ...state, status: GameStatus.Assigned }, 2)),
    );

    expect(screen.getByRole('heading', { name: '游戏规则' })).toBeVisible();
    expect(screen.getByTestId(TESTIDS.gameRulesSubmitButton)).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('房间状态或权限已变化');
    expect(session.dispatch).not.toHaveBeenCalled();
    expect(dialog.onSaved).not.toHaveBeenCalled();
  });
});

describe('GameRulesScreen in a dialog', () => {
  it('renders no page title and takes no page focus', async () => {
    const state = buildWerewolfTestView({ roomCode: '2468', hostUserId: 'test-uid' });
    const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
      readyLinkSnapshot(
        testIdentity('werewolf', { roomCode: '2468', hostUserId: 'test-uid' }),
        createRoomSnapshot(state, 1),
      ),
    );
    requestHostPageFocus();
    renderRules({ roles: ROLES, rules: {}, existingRoomCode: '2468' }, session, {
      onBack: vi.fn(),
      onSaved: vi.fn(),
    });
    await expectNoPageTitleIn(() => screen.findByRole('heading', { name: '游戏规则' }));
  });
});
