/**
 * ConfigScreen: rendering, and the handoff to the Rules step — validated roles plus the current
 * rules (remembered for a new room, the room's own when editing, Rules-step edits when handed
 * back). Nominate mode submits directly.
 */
import type {
  GameRuleOverrides,
  RoleId,
  WerewolfPublicCommand,
  WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { PRESET_TEMPLATES } from '@game-judge/game-engine/games/werewolf/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';

import { useAuthContext } from '@/contexts/AuthContext';
import { setRememberedGameConfigField } from '@/features/settings/rememberedGameConfigs';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';
import type { WerewolfConfigParams, WerewolfRulesParams } from '@/games/werewolf/navigation/types';
import { ConfigScreen } from '@/games/werewolf/screens/ConfigScreen/ConfigScreen';
import { expectNoPageTitleIn, requestHostPageFocus } from '@/test-utils/dialogPageTitle';
import {
  createFakeRoomLink,
  type FakeRoomLink,
  idleLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { buildWerewolfTestView } from '@/test-utils/werewolfState';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));

type WerewolfFakeLink = FakeRoomLink<WerewolfView, WerewolfPublicCommand>;

const BOARD: readonly RoleId[] = ['villager', 'villager', 'wolf', 'wolf', 'seer', 'witch'];

function createSession(): WerewolfFakeLink {
  return createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
    idleLinkSnapshot<WerewolfView>(),
    () => Promise.resolve(successfulRoomCommand(buildWerewolfTestView())),
  );
}

function publishRoom(session: WerewolfFakeLink, state: WerewolfView, revision: number) {
  session.publish(
    readyLinkSnapshot<WerewolfView>(
      testIdentity('werewolf', { roomCode: state.roomCode, hostUserId: state.hostUserId }),
      createRoomSnapshot(state, revision),
    ),
  );
}

function readyRoom(session: WerewolfFakeLink, rules: GameRuleOverrides): WerewolfView {
  const state = buildWerewolfTestView({ rules, templateRoles: [...BOARD] });
  publishRoom(session, state, 1);
  return state;
}

function renderConfigScreen(params: WerewolfConfigParams, session = createSession()) {
  const callbacks = {
    onPickBoard: vi.fn<() => void>(),
    onContinue: vi.fn<(rulesParams: WerewolfRulesParams) => void>(),
    onReturnToRoom: vi.fn<(roomCode: string) => void>(),
  };
  const router = createMemoryRouter([
    { path: '/games', element: <p>games</p> },
    {
      path: '/',
      element: <ConfigScreen session={session} params={params} exitPath="/games" {...callbacks} />,
    },
  ]);
  render(<RouterProvider router={router} />);
  return { callbacks, router };
}

/** The chip wrapper carries the selection state now that the badge is gone. */
function chipSelected(id: string): boolean {
  const chip = screen.getByTestId(TESTIDS.configRoleChip(id));
  return chip.closest('.config-role-chip')?.getAttribute('data-selected') === 'true';
}

/** Long-press a chip to open its role info card (a tap toggles instead). */
function longPressChip(id: string) {
  const chip = screen.getByTestId(TESTIDS.configRoleChip(id));
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(chip);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.pointerUp(chip);
  } finally {
    vi.useRealTimers();
  }
}

/** selectionToRoles re-derives order from the chip layout, so compare as a multiset. */
function sortedRoles(roles: readonly RoleId[]): RoleId[] {
  return [...roles].sort();
}

function lastHandoff(onContinue: ReturnType<typeof renderConfigScreen>['callbacks']['onContinue']) {
  const handoff = onContinue.mock.lastCall?.[0];
  if (handoff === undefined) throw new Error('ConfigScreen did not hand off to the Rules step');
  return handoff;
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'host', displayName: '房主' },
  } as ReturnType<typeof useAuthContext>);
});

describe('ConfigScreen rendering', () => {
  it('shows the preset pill, player count, faction tabs and the good-faction roles', () => {
    renderConfigScreen({ presetName: '预女猎白' });

    expect(screen.getByTestId(TESTIDS.configTemplatePill)).toHaveTextContent('预女猎白');
    expect(screen.getByText('12人')).toBeInTheDocument();
    expect(screen.queryByText(/已选\s*12\s*人/)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configFactionTab('Villager'))).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configFactionTab('Wolf'))).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configFactionTab('Special'))).toBeInTheDocument();
    expect(screen.getByText('神职')).toBeInTheDocument();
    expect(screen.getByText('女巫')).toBeInTheDocument();
    expect(screen.getByText('预言家')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configStepperDec('villager'))).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configClearRoles)).toHaveAccessibleName('清空角色');
    expect(screen.getByTestId(TESTIDS.configNextButton)).toHaveTextContent('下一步：规则');
    const guide = screen.getByRole('list', { name: '选角操作' });
    expect(guide).toHaveTextContent('点按选中或移除');
    expect(guide).toHaveTextContent('长按查看介绍');
    expect(guide).toHaveTextContent('变体在介绍中切换');
  });

  it('switches faction tabs and steps bulk roles', async () => {
    renderConfigScreen({ presetName: '预女猎白' });

    fireEvent.click(screen.getByTestId(TESTIDS.configFactionTab('Wolf')));
    expect(await screen.findByTestId(TESTIDS.configStepperCount('wolf'))).toHaveTextContent('4');
    fireEvent.click(screen.getByTestId(TESTIDS.configStepperDec('wolf')));

    expect(screen.getByTestId(TESTIDS.configStepperCount('wolf'))).toHaveTextContent('3');
    expect(screen.getByText('11人')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configTemplatePill)).toHaveTextContent('自定义');
  });

  it('switches a variant from the role card opened by long-pressing the chip', async () => {
    renderConfigScreen({ presetName: '预女猎白' });

    longPressChip('witch');
    await userEvent.click(screen.getByRole('radio', { name: '毒师' }));

    const chip = screen.getByTestId(TESTIDS.configRoleChip('witch'));
    expect(chip).toHaveTextContent('毒师');
    expect(within(chip).getByAltText('')).toHaveAttribute('src', getRolePortrait('poisoner').url);
    expect(chipSelected('witch')).toBe(true);
  });

  it('switches a variant without adding an unselected role to the board', async () => {
    renderConfigScreen({ presetName: '预女猎白' });
    // Start from a board without the witch: deselect by tapping the chip first.
    fireEvent.click(screen.getByTestId(TESTIDS.configRoleChip('witch')));
    expect(screen.getByText('11人')).toBeInTheDocument();

    longPressChip('witch');
    await userEvent.click(screen.getByRole('radio', { name: '毒师' }));

    // The chip shows the chosen variant, but the role stays off the board.
    expect(screen.getByTestId(TESTIDS.configRoleChip('witch'))).toHaveTextContent('毒师');
    expect(chipSelected('witch')).toBe(false);
    expect(screen.getByText('11人')).toBeInTheDocument();

    // The remembered variant applies when the role is added later.
    fireEvent.click(screen.getByRole('button', { name: '加入板子' }));
    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument(),
    );
    expect(screen.getByText('12人')).toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.configRoleChip('witch'))).toHaveTextContent('毒师');
  });

  it('opens the role card on a long-press and adds the role from the card', async () => {
    renderConfigScreen({ presetName: '预女猎白' });
    // Start from a board without the witch: deselect by tapping the chip first.
    fireEvent.click(screen.getByTestId(TESTIDS.configRoleChip('witch')));
    expect(screen.getByText('11人')).toBeInTheDocument();

    longPressChip('witch');
    fireEvent.click(screen.getByRole('button', { name: '加入板子' }));

    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument(),
    );
    expect(screen.getByText('12人')).toBeInTheDocument();
    expect(chipSelected('witch')).toBe(true);
  });

  it('removes the role from the card when it is already selected', async () => {
    renderConfigScreen({ presetName: '预女猎白' });

    longPressChip('witch');
    fireEvent.click(screen.getByRole('button', { name: '移出板子' }));

    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument(),
    );
    expect(screen.getByText('11人')).toBeInTheDocument();
    expect(chipSelected('witch')).toBe(false);
  });

  it('toggles a role by tapping the chip without opening the card', () => {
    renderConfigScreen({ presetName: '预女猎白' });

    fireEvent.click(screen.getByTestId(TESTIDS.configRoleChip('witch')));

    expect(screen.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument();
    expect(screen.getByText('11人')).toBeInTheDocument();
  });

  it('opens the board picker from the template pill', () => {
    const { callbacks } = renderConfigScreen({ presetName: '预女猎白' });

    fireEvent.click(screen.getByTestId(TESTIDS.configTemplatePill));

    expect(callbacks.onPickBoard).toHaveBeenCalledTimes(1);
  });

  it('pushes the board picker in the same sheet, its filter over it, and goes back one step at a time', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn<() => void>();
    render(
      <MemoryRouter>
        <ConfigScreen
          session={createSession()}
          params={{ presetName: '预女猎白' }}
          exitPath="/games"
          onPickBoard={vi.fn()}
          onContinue={vi.fn()}
          onReturnToRoom={vi.fn()}
          nominationDialog={{ open: true, title: '建议板子', onClose }}
        />
      </MemoryRouter>,
    );
    const settings = screen.getByRole('dialog', { name: '建议板子' });
    await user.click(screen.getByTestId(TESTIDS.configTemplatePill));
    // One sheet: the picker is a subpage of the settings panel, not a second panel.
    expect(screen.getAllByRole('dialog')).toEqual([settings]);
    expect(screen.getByRole('heading', { name: '选择板子' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '筛选角色' }));
    expect(screen.getByRole('dialog', { name: '筛选角色' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '筛选角色' })).toBeNull());
    expect(screen.getByRole('heading', { name: '选择板子' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('heading', { name: '选择板子' })).toBeNull());
    expect(screen.getByRole('dialog', { name: '建议板子' })).toBe(settings);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves for the exit path when Back is pressed on a directly opened flow', async () => {
    const { router } = renderConfigScreen({ presetName: '预女猎白' });

    fireEvent.click(screen.getByTestId(TESTIDS.configBackButton));

    await waitFor(() => expect(router.state.location.pathname).toBe('/games'));
  });
});

describe('ConfigScreen → Rules handoff', () => {
  it('hands the validated preset roles and remembered rules to the Rules step for a new room', () => {
    setRememberedGameConfigField('werewolf', 'witchCanSelfHeal', true);
    const preset = PRESET_TEMPLATES.find((template) => template.name === '预女猎白');
    if (preset === undefined) throw new Error('Missing preset 预女猎白');
    const { callbacks } = renderConfigScreen({ presetName: '预女猎白' });

    fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

    expect(callbacks.onContinue).toHaveBeenCalledTimes(1);
    const handoff = lastHandoff(callbacks.onContinue);
    expect(sortedRoles(handoff.roles)).toEqual(sortedRoles(preset.roles));
    expect(handoff.rules).toEqual({ isSheriffElectionEnabled: true, witchCanSelfHeal: true });
    expect(handoff.existingRoomCode).toBeUndefined();
  });

  it('carries rules edited on the Rules step back through updatedRules', () => {
    const { callbacks } = renderConfigScreen({
      presetName: '预女猎白',
      updatedRules: { isSheriffElectionEnabled: false, isPlagueMode: true },
    });

    fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

    expect(lastHandoff(callbacks.onContinue).rules).toEqual({
      isSheriffElectionEnabled: false,
      isPlagueMode: true,
    });
  });

  it.each([true, false])(
    'uses the existing room sheriff setting %s instead of the remembered preference in edit mode',
    (isSheriffElectionEnabled) => {
      setRememberedGameConfigField(
        'werewolf',
        'isSheriffElectionEnabled',
        !isSheriffElectionEnabled,
      );
      const session = createSession();
      const state = readyRoom(session, { isSheriffElectionEnabled });
      const { callbacks } = renderConfigScreen({ existingRoomCode: state.roomCode }, session);

      fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

      const handoff = lastHandoff(callbacks.onContinue);
      expect(sortedRoles(handoff.roles)).toEqual(sortedRoles(BOARD));
      expect(handoff.rules).toEqual({ isSheriffElectionEnabled });
      expect(handoff.existingRoomCode).toBe(state.roomCode);
    },
  );

  it('keeps the edited board when the room publishes a new revision', () => {
    const session = createSession();
    const state = readyRoom(session, {});
    const { callbacks } = renderConfigScreen({ existingRoomCode: state.roomCode }, session);

    fireEvent.click(screen.getByTestId(TESTIDS.configRoleChip('hunter')));
    // Another player takes a seat: the authoritative snapshot moves on.
    act(() => publishRoom(session, { ...state }, 2));
    fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

    expect(sortedRoles(lastHandoff(callbacks.onContinue).roles)).toEqual(
      sortedRoles([...BOARD, 'hunter']),
    );
  });

  it('freezes the board while the nomination runs: the draft and every key editing it wait', async () => {
    let settle: () => void = () => {
      throw new Error('the nomination has not been sent');
    };
    const session = createFakeRoomLink<WerewolfView, WerewolfPublicCommand>(
      idleLinkSnapshot<WerewolfView>(),
      () =>
        new Promise((resolve) => {
          settle = () => resolve(successfulRoomCommand(buildWerewolfTestView()));
        }),
    );
    const state = readyRoom(session, {});
    const { callbacks } = renderConfigScreen(
      { nominateMode: { roomCode: state.roomCode } },
      session,
    );
    const frozen = () => [
      screen.getByTestId(TESTIDS.configRoleChip('seer')),
      screen.getByTestId(TESTIDS.configStepperDec('villager')),
      screen.getByTestId(TESTIDS.configTemplatePill),
      screen.getByTestId(TESTIDS.configClearRoles),
    ];
    for (const key of frozen()) expect(key).toBeEnabled();

    fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

    await waitFor(() => expect(session.dispatch).toHaveBeenCalledOnce());
    for (const key of frozen()) expect(key).toBeDisabled();
    expect(screen.getByTestId(TESTIDS.configNextButton)).toHaveAttribute('aria-busy', 'true');
    // A browser dispatches no click at a control its fieldset disables (fireEvent would).
    const seerBefore = chipSelected('seer');
    await userEvent.click(screen.getByTestId(TESTIDS.configRoleChip('seer')));
    expect(chipSelected('seer')).toBe(seerBefore);

    await act(async () => settle());
    await waitFor(() => expect(callbacks.onReturnToRoom).toHaveBeenCalledWith(state.roomCode));
    for (const key of frozen()) expect(key).toBeEnabled();
  });

  it('submits a board nomination directly without visiting the Rules step', async () => {
    const session = createSession();
    const state = readyRoom(session, {});
    const { callbacks } = renderConfigScreen(
      { nominateMode: { roomCode: state.roomCode } },
      session,
    );

    expect(screen.getByTestId(TESTIDS.configNextButton)).toHaveTextContent('提交建议');
    fireEvent.click(screen.getByTestId(TESTIDS.configNextButton));

    await waitFor(() => expect(callbacks.onReturnToRoom).toHaveBeenCalledWith(state.roomCode));
    const command = session.dispatch.mock.lastCall?.[0];
    expect(command).toMatchObject({ type: 'werewolf.board.nominate', displayName: '房主' });
    expect(command?.type === 'werewolf.board.nominate' && sortedRoles(command.roles)).toEqual(
      sortedRoles(BOARD),
    );
    expect(callbacks.onContinue).not.toHaveBeenCalled();
  });
});

describe('ConfigScreen in a dialog', () => {
  it('renders no page title and takes no page focus', async () => {
    requestHostPageFocus();
    render(
      <MemoryRouter>
        <ConfigScreen
          session={createSession()}
          params={{ presetName: '预女猎白' }}
          exitPath="/games"
          onPickBoard={vi.fn()}
          onContinue={vi.fn()}
          onReturnToRoom={vi.fn()}
          nominationDialog={{ open: true, title: '建议板子', onClose: vi.fn() }}
        />
      </MemoryRouter>,
    );
    await expectNoPageTitleIn(() => screen.findByRole('dialog', { name: '建议板子' }));
  });
});
