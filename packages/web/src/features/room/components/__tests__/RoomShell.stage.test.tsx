/**
 * The shell's status, action zone, header menu and stage content: a stage has no action zone or
 * takeover banner, reaches everything else through the header's menu, and rejects models carrying
 * bottom content.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';

import { ACCOUNT_ENTRY_CLASS } from '@/components/avatar/AccountAvatar';
import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import {
  createRoomShellModel,
  type RoomShellModelInput,
} from '@/features/room/model/createRoomShellModel';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { RoomBoardStatusModel } from '@/features/room/model/RoomBoardStatus';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  buildGuideAction,
  buildStrategyAction,
  ROOM_ROUND_DEALT,
  roomLobby,
  type RoomRound,
} from '@/features/room/model/roomDirectoryActions';
import type { RoomMenuDirectory } from '@/features/room/model/RoomMenu';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import type { RoomStageHudModel } from '@/features/room/model/RoomStage';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { roomMenuSection } from '@/test-utils/roomMenu';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { viewerFor } from '@/test-utils/roomViewer';
import { TESTIDS } from '@/testids';

import { RoomShell } from '../RoomShell';
import type { RoomStageHudEntry } from '../RoomStageHud';

// A menu row's confirmation asks in a dialog; the stand-in answers yes so the row's action runs.
vi.mock('@/features/room/confirm', () => ({
  confirmAction: vi.fn(({ onConfirm }: { readonly onConfirm: () => void }) => onConfirm()),
}));

const deniedCapabilities: RoomCapabilities = {
  canTakeSeat: { isAllowed: false, reason: null },
  canMoveSeat: { isAllowed: false, reason: null },
  canLeaveSeat: { isAllowed: false, reason: null },
  canKickSeat: { isAllowed: false, reason: null },
  canClearSeats: { isAllowed: false, reason: null },
  canFillBots: { isAllowed: false, reason: null },
  canConfigureGame: { isAllowed: false, reason: null },
  canViewProfiles: { isAllowed: false, reason: null },
  canTakeOverBots: { isAllowed: false, reason: null },
  canShareRoom: { isAllowed: false, reason: null },
  shouldConfirmExit: false,
};

const EMPTY_STACK: RoomPlayerActionModel = {
  message: null,
  progress: null,
  actions: [],
  group: null,
};

const EMPTY_DIRECTORY: RoomMenuDirectory = {
  main: [],
  guide: buildGuideAction({ testID: TESTIDS.roomGuideButton('drawguess'), onPress: () => {} }),
  strategy: null,
  manual: [],
  openConfiguration: null,
};

type TestRoomShellProps = Omit<
  ComponentProps<typeof RoomShell>,
  'directory' | 'stepHeading' | 'round'
> & {
  readonly directory?: RoomMenuDirectory;
  /** These cases play a dealt round unless one says otherwise. */
  readonly round?: RoomRound;
  readonly stepHeading?: ComponentProps<typeof RoomShell>['stepHeading'];
};

/** These cases exercise the shell without a shared step unless one says otherwise. */
function TestRoomShell({
  directory = EMPTY_DIRECTORY,
  stepHeading = null,
  round = ROOM_ROUND_DEALT,
  ...props
}: TestRoomShellProps) {
  return <RoomShell {...props} directory={directory} stepHeading={stepHeading} round={round} />;
}

const HUD: RoomStageHudModel = {
  chips: [{ key: 'step', label: '第 2/5 棒', detail: null, tone: 'neutral' }],
  roster: null,
  timer: { label: '作答', remainingSeconds: 30, totalSeconds: 60 },
  secondaryChips: [],
};

function shellInput(overrides: Partial<RoomShellModelInput> = {}): RoomShellModelInput {
  const viewer = viewerFor('host');
  return {
    roomCode: '1234',
    gameType: 'werewolf',
    commands: testKeyGroup(),
    viewer,
    phase: 'answering',
    step: null,
    isAudioPlaying: false,
    capabilities: deniedCapabilities,
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    user: null,
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
    seatSource: seatSource([seatViewModel(0, { isSelf: true }), seatViewModel(1, { isBot: true })]),
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    seatConfirmation: null,
    profile: null,
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    playerActions: EMPTY_STACK,
    buildHostManagement: () => ({
      task: null,
      actions: [
        {
          key: 'abort',
          label: '结束本局',
          icon: 'stop-circle-outline',
          category: 'danger',
          confirmation: { title: '结束本局？', tone: 'danger' },
          stageMenuRole: 'abort',
          press: { kind: 'open', onPress: vi.fn() },
        },
      ],
    }),
    controlledSeat: null,
    ...overrides,
  };
}

function renderStage(overrides: Partial<RoomShellModelInput> = {}, hudAction?: RoomStageHudEntry) {
  return render(
    <TestRoomShell
      model={createRoomShellModel(shellInput(overrides))}
      content={{
        kind: 'stage',
        hud: HUD,
        ...(hudAction === undefined ? {} : { hudAction }),
        element: <p>舞台内容</p>,
      }}
      leadingExtraActions={null}
      directory={EMPTY_DIRECTORY}
      gameOverlays={null}
    />,
  );
}

describe('RoomShell stage content', () => {
  beforeAll(() => {
    // jsdom reports a 0 layout width, which the room layout rejects; use a phone width.
    Object.defineProperty(document.documentElement, 'clientWidth', {
      configurable: true,
      value: 390,
    });
  });

  it('keeps the admin shortcut as the only room title action', () => {
    const onTitlePress = vi.fn();
    renderStage({ onTitlePress });
    const title = screen.getByRole('button', { name: '房间 1234' });
    expect(title).toHaveAccessibleDescription('连续点击四次进入管理后台');
    fireEvent.click(title);
    expect(onTitlePress).toHaveBeenCalledTimes(1);
  });

  it('places status, progress and game status content above the seats rather than in the action zone', () => {
    const { container } = render(
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            playerActions: {
              ...EMPTY_STACK,
              message: '等待下一阶段',
              progress: { current: 2, total: 5, label: '行动中' },
            },
          }),
        )}
        content={{
          kind: 'seats',
          contextHeader: null,
          boardStatus: {
            context: '第2轮',
            message: '等待下一阶段',
            progress: null,
            pendingSeats: null,
            icon: null,
            tracks: [
              {
                key: 'record',
                layout: 'cells',
                settlement: 'outcome',
                heading: '本局记录',
                accessibleLabel: '本局记录',
                cells: [
                  {
                    key: '1',
                    state: 'current',
                    value: '1',
                    caption: null,
                    accessibleLabel: '第1格',
                    detail: null,
                  },
                ],
              },
            ],
            footnote: null,
          },
          beforeSeatBoard: <p>座位说明</p>,
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    const status = screen.getByTestId(TESTIDS.actionMessage);
    const progress = screen.getByTestId(TESTIDS.roomProgressIndicator);
    const summary = screen.getByText('本局记录');
    const seatGrid = container.querySelector('.seat-grid');
    if (seatGrid === null) throw new Error('Expected the seat grid');
    expect(
      status.compareDocumentPosition(seatGrid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      progress.compareDocumentPosition(seatGrid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      summary.compareDocumentPosition(seatGrid) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(status.closest('.room-board-information')).toContainElement(
      screen.getByText('座位说明'),
    );
    expect(status.closest('.room-board-seats')).toBeNull();
    // One scroller for the whole column: the information and the seats are siblings inside it.
    const column = status.closest('.room-board-column');
    expect(column).not.toBeNull();
    expect(seatGrid.closest('.room-board-column')).toBe(column);
    expect(column?.querySelectorAll('.room-board-information, .room-board-seats')).toHaveLength(2);
    expect(screen.queryByTestId(TESTIDS.roomActionZone)).not.toBeInTheDocument();
    expect(screen.getAllByText('本局记录')).toHaveLength(1);
    expect(status.closest('.room-compact-status')).toContainElement(summary);
  });

  it('renders exactly one board status bar whatever the game, prompt and lobby state', () => {
    const gameStatus: RoomBoardStatusModel = {
      context: '白天 · 警长竞选',
      message: '等待投票',
      progress: '已投 1/2',
      pendingSeats: { seats: [1], kind: 'vote', eligibleCount: 2 },
      icon: null,
      tracks: [
        {
          key: 'election',
          layout: 'cells',
          settlement: 'outcome',
          heading: '竞选轨道',
          accessibleLabel: '竞选轨道',
          cells: [
            {
              key: '1',
              state: 'current',
              value: '1',
              caption: null,
              accessibleLabel: '第1格',
              detail: null,
            },
          ],
        },
      ],
      footnote: null,
    };
    const cases: readonly {
      readonly name: string;
      readonly input: Partial<RoomShellModelInput>;
      readonly boardStatus: RoomBoardStatusModel | null;
      readonly round?: RoomRound;
    }[] = [
      { name: 'game status', input: {}, boardStatus: gameStatus },
      { name: 'game status with audio', input: { isAudioPlaying: true }, boardStatus: gameStatus },
      {
        name: 'game status with selection',
        input: {
          playerActions: {
            ...EMPTY_STACK,
            message: '请选择玩家',
            actions: [
              {
                key: 'cancel',
                label: '取消',
                audience: 'participant',
                category: 'player',
                standing: 'available',
                press: { kind: 'open', onPress: vi.fn() },
              },
            ],
          },
        },
        boardStatus: gameStatus,
      },
      {
        name: 'lobby',
        input: {},
        boardStatus: null,
        round: roomLobby({ label: '开始游戏', occupiedSeats: 1 }),
      },
      {
        name: 'shell status only',
        input: { playerActions: { ...EMPTY_STACK, message: '等待下一阶段' } },
        boardStatus: null,
      },
    ];
    for (const testCase of cases) {
      const { container, unmount } = render(
        <TestRoomShell
          model={createRoomShellModel(shellInput(testCase.input))}
          content={{
            kind: 'seats',
            contextHeader: null,
            boardStatus: testCase.boardStatus,
            beforeSeatBoard: <p>座位说明</p>,
          }}
          phaseLabel="白天"
          {...(testCase.round === undefined ? {} : { round: testCase.round })}
          leadingExtraActions={null}
          gameOverlays={null}
        />,
      );
      expect(container.querySelectorAll('.room-compact-status'), testCase.name).toHaveLength(1);
      if (testCase.boardStatus !== null) {
        expect(screen.getAllByText('竞选轨道'), testCase.name).toHaveLength(1);
      }
      unmount();
    }
  });

  it('keeps settings in the header without adding a settings key to the action zone', () => {
    const onUserActionPress = vi.fn();
    render(
      <TestRoomShell
        model={createRoomShellModel(shellInput({ onUserActionPress }))}
        content={{
          kind: 'seats',
          contextHeader: null,
          beforeSeatBoard: <p>座位说明</p>,
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    expect(screen.queryByTestId(TESTIDS.roomUserSettingsCard)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(TESTIDS.roomUserSettingsButton));
    expect(onUserActionPress).toHaveBeenCalledOnce();
  });

  it('renders the account entry as the plain avatar with the pack badge, as on Home', () => {
    render(
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            user: { id: 'u1', avatarUrl: null },
            gachaStatus: { normalPacks: 120, goldenPacks: 3 },
          }),
        )}
        content={{
          kind: 'seats',
          contextHeader: null,
          beforeSeatBoard: <p>座位说明</p>,
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    const entry = screen.getByTestId(TESTIDS.roomUserSettingsButton);
    // The press is the shared Pressable (no look of its own) around Home's account-entry face.
    expect(entry).toHaveClass('pressable');
    expect(entry).not.toHaveClass('icon-button');
    const face = entry.firstElementChild;
    expect(face).toHaveClass(ACCOUNT_ENTRY_CLASS);
    expect(entry.children).toHaveLength(1);
    const avatar = within(entry).getByRole('img', { name: '头像' });
    expect(avatar).toHaveClass('avatar');
    // No wrapper between the face and the avatar may re-shape it.
    expect(avatar.parentElement).toBe(face);
    expect(within(entry).getByRole('img', { name: '123 个未开卡包' })).toHaveTextContent('99+');
  });

  it('keeps settings in the header and out of the menu', async () => {
    const onUserActionPress = vi.fn();
    render(
      <TestRoomShell
        model={createRoomShellModel(shellInput({ onUserActionPress }))}
        content={{ kind: 'stage', hud: HUD, element: <p>舞台内容</p> }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
    await screen.findByTestId(TESTIDS.roomMenuSheet);
    expect(screen.queryByTestId(TESTIDS.roomUserSettingsCard)).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId(TESTIDS.roomUserSettingsButton));
    expect(onUserActionPress).toHaveBeenCalledOnce();
  });

  it('keeps the illustrated lobby menu before the account in the shared header', () => {
    render(
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            onUserActionPress: vi.fn(),
            capabilities: {
              ...deniedCapabilities,
              canShareRoom: { isAllowed: true, execute: vi.fn() },
            },
          }),
        )}
        content={{
          kind: 'seats',
          identityBoard: { progress: null },
          contextHeader: null,
          beforeSeatBoard: <p>本局板子</p>,
        }}
        phaseLabel="待开局"
        round={roomLobby({ label: '分配角色', occupiedSeats: 2 })}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    const menu = screen.getByTestId(TESTIDS.roomMenuButton);
    expect(screen.getByTestId(TESTIDS.roomHeader)).toContainElement(menu);
    expect(menu).toAppearBefore(screen.getByTestId(TESTIDS.roomUserSettingsButton));
    expect(screen.queryByText('狼人杀')).not.toBeInTheDocument();
    const status = screen.getByTestId(TESTIDS.roomBoardStatus);
    expect(status).toHaveTextContent('已入座 2 / 2 人');
    expect(status).not.toHaveTextContent(/待开局|座位已满/);
    expect(status.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('game-art/werewolf.webp'),
    );
  });

  it('shows the public viewing checkpoint independently of private actions and hides it during narration', () => {
    const room = (viewedCount: number, isAudioPlaying = false) => (
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            viewer: viewerFor('spectator'),
            isAudioPlaying,
            playerActions: { ...EMPTY_STACK, message: '等待玩家查看身份' },
          }),
        )}
        phaseLabel="已发牌"
        content={{
          kind: 'seats',
          identityBoard: { progress: { viewedCount, totalSeats: 2 } },
          contextHeader: null,
          beforeSeatBoard: <p>本局板子</p>,
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const view = render(room(0));
    const status = screen.getByTestId(TESTIDS.roomBoardStatus);
    expect(status).toHaveTextContent('已发牌');
    expect(status).toHaveTextContent('已查看 0 / 2 人');
    view.rerender(room(1));
    expect(status).toHaveTextContent('已查看 1 / 2 人');
    expect(status).toHaveTextContent('等待玩家查看身份');
    expect(screen.queryByTestId(TESTIDS.roomViewIdentityButton)).toBeNull();
    view.rerender(room(1, true));
    expect(status).not.toHaveTextContent('已查看');
    expect(within(status).getByTestId(TESTIDS.audioWaitingMessage)).toBeVisible();
  });

  it('updates the lobby status for empty seats, the host and other players', () => {
    const key = HOST_ACTION_KEYS.assignRoles;
    const makeRoom = (
      occupiedSeats: number,
      isHost: boolean,
      blockedReason?: string | null,
      pendingKey: string | null = null,
    ) => (
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            viewer: viewerFor(isHost ? 'host' : 'seated'),
            commands: testKeyGroup(
              pendingKey === null ? IDLE_KEY_GROUP_FLIGHT : { inFlight: true, pendingKey },
            ),
            playerActions: { ...EMPTY_STACK, message: '等待所有玩家入座' },
            buildHostManagement: () => ({
              task: { kind: 'moves', moves: [{ actionKey: key, standing: 'awaited' }] },
              actions: [
                {
                  key,
                  label: '分配角色',
                  icon: 'person-outline',
                  category: 'host',
                  press:
                    blockedReason === undefined
                      ? { kind: 'submit', submit: commandSubmitKey(key, '分配角色', vi.fn()) }
                      : { kind: 'blocked', reason: blockedReason },
                },
              ],
            }),
          }),
        )}
        content={{
          kind: 'seats',
          contextHeader: null,
          beforeSeatBoard: <p>角色配置</p>,
        }}
        phaseLabel="待开局"
        round={roomLobby({ label: '分配角色', occupiedSeats })}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const view = render(makeRoom(1, true));
    expect(screen.getByTestId(TESTIDS.roomBoardStatus)).not.toHaveTextContent(/待开局|座位已满/);
    expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('等待玩家入座');
    expect(screen.getByTestId(TESTIDS.roomBoardStatus)).toHaveTextContent('已入座 1 / 2 人');
    const statusCard = screen.getByTestId(TESTIDS.actionMessage).closest('.room-compact-status');
    expect(statusCard).toHaveTextContent('已入座 1 / 2 人');
    expect(statusCard).not.toContainElement(screen.getByText('角色配置'));
    expect(screen.getByText('角色配置').closest('.room-board-information')).toContainElement(
      screen.getByTestId(TESTIDS.actionMessage),
    );
    view.rerender(makeRoom(2, true));
    expect(screen.getByTestId(TESTIDS.roomBoardStatus)).not.toHaveTextContent(/待开局|座位已满/);
    expect(statusCard).toHaveTextContent(/^已入座 2 \/ 2 人可以分配角色$/);
    expect(screen.getByRole('button', { name: '分配角色' })).toBeEnabled();
    view.rerender(makeRoom(2, true, undefined, key));
    expect(statusCard).toHaveTextContent('正在分配角色…');
    view.rerender(makeRoom(2, true, undefined, 'other'));
    expect(statusCard).toHaveTextContent('有操作正在提交，请稍候');
    view.rerender(makeRoom(2, false));
    expect(screen.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('等待房主分配角色');
    view.rerender(makeRoom(2, true, '请稍候'));
    expect(statusCard).toHaveTextContent('请稍候');
    view.rerender(makeRoom(2, true, null));
    expect(statusCard).toHaveTextContent(/^已入座 2 \/ 2 人$/);
  });

  it('does not treat a ready optional host move as the awaited lobby command', () => {
    const room = (pendingKey: string | null, awaitsStart: boolean) => (
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            commands: testKeyGroup(
              pendingKey === null ? IDLE_KEY_GROUP_FLIGHT : { inFlight: true, pendingKey },
            ),
            buildHostManagement: () => ({
              task: {
                kind: 'moves',
                moves: [
                  { actionKey: 'settings', standing: 'available' },
                  ...(awaitsStart ? [{ actionKey: 'start', standing: 'awaited' } as const] : []),
                ],
              },
              actions: [
                {
                  key: 'settings',
                  category: 'host',
                  label: '设置',
                  icon: 'person-outline',
                  press: { kind: 'open', onPress: vi.fn() },
                },
                {
                  key: 'start',
                  category: 'host',
                  label: '开始游戏',
                  icon: 'person-outline',
                  press: { kind: 'submit', submit: commandSubmitKey('start', '开始游戏', vi.fn()) },
                },
              ],
            }),
          }),
        )}
        content={{ kind: 'seats', contextHeader: null, beforeSeatBoard: <p>角色配置</p> }}
        round={roomLobby({ label: '开始游戏', occupiedSeats: 2 })}
        phaseLabel="待开局"
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const view = render(room(null, false));
    const board = screen.getByTestId(TESTIDS.roomBoardStatus);
    expect(board).toHaveTextContent(/^已入座 2 \/ 2 人$/);
    view.rerender(room('start', true));
    expect(board).toHaveTextContent('正在启动游戏…');
    view.rerender(room('other', true));
    expect(board).toHaveTextContent('有操作正在提交，请稍候');
    view.rerender(room(null, true));
    expect(board).toHaveTextContent('可以开始游戏');
  });

  it('stands the guide and the strategy in the lookup bar before the round deals, the configuration in the menu after', async () => {
    const guideTestID = TESTIDS.roomGuideButton('werewolf');
    const onOpenConfiguration = vi.fn();
    // As every game declares it: the configuration opens once the round has dealt.
    const directoryFor = (isLobby: boolean): RoomMenuDirectory => ({
      ...EMPTY_DIRECTORY,
      guide: buildGuideAction({ testID: guideTestID, onPress: vi.fn() }),
      strategy: buildStrategyAction({ onPress: vi.fn() }),
      openConfiguration: isLobby ? null : onOpenConfiguration,
    });
    const makeRoom = (isLobby: boolean) => (
      <TestRoomShell
        model={createRoomShellModel(shellInput({ viewer: viewerFor('seated') }))}
        content={{
          kind: 'seats',
          contextHeader: null,
          beforeSeatBoard: <p>角色配置</p>,
        }}
        round={isLobby ? roomLobby({ label: '分配角色', occupiedSeats: 2 }) : ROOM_ROUND_DEALT}
        directory={directoryFor(isLobby)}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const view = render(makeRoom(true));
    const lookups = screen.getByTestId(TESTIDS.roomActionZoneLookups);
    expect(
      within(lookups)
        .getAllByRole('button')
        .map((key) => key.textContent),
    ).toEqual(['玩法', '攻略']);
    expect(within(lookups).getByTestId(guideTestID)).toHaveAccessibleName('玩法');
    // They were the menu's only entries for this viewer: with them in the bar, the menu is empty.
    expect(screen.queryByTestId(TESTIDS.roomMenuButton)).toBeNull();

    view.unmount();
    render(makeRoom(false));
    expect(screen.queryByTestId(TESTIDS.roomConfigurationButton)).toBeNull();
    fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
    const dealtMenu = await screen.findByTestId(TESTIDS.roomMenuSheet);
    const manual = within(roomMenuSection(within(dealtMenu), '手册'));
    expect(manual.getByTestId(guideTestID)).toHaveTextContent('玩法');
    expect(manual.getByRole('button', { name: '攻略' })).toBeInTheDocument();
    fireEvent.click(within(dealtMenu).getByRole('button', { name: '本局配置' }));
    await waitFor(() => expect(onOpenConfiguration).toHaveBeenCalledOnce());
  });

  it('stands the guide in the lookup bar in a lobby without a seat call, and no seat status', () => {
    const guideTestID = TESTIDS.roomGuideButton('toolbox');
    render(
      <TestRoomShell
        model={createRoomShellModel(shellInput({ viewer: viewerFor('seated') }))}
        content={{ kind: 'workspace', element: <p>工作台</p> }}
        round={roomLobby(null)}
        directory={{
          ...EMPTY_DIRECTORY,
          guide: buildGuideAction({ testID: guideTestID, onPress: vi.fn() }),
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    const lookups = screen.getByTestId(TESTIDS.roomActionZoneLookups);
    expect(
      within(lookups)
        .getAllByRole('button')
        .map((key) => key.textContent),
    ).toEqual(['玩法']);
    expect(screen.queryByTestId(TESTIDS.roomMenuButton)).toBeNull();
  });

  it('shows the host’s seat task in the action zone and hides the zone during narration', () => {
    const model = (isAudioPlaying: boolean) =>
      createRoomShellModel(
        shellInput({
          isAudioPlaying,
          playerActions: { ...EMPTY_STACK, message: '等待下一阶段' },
          buildHostManagement: () => ({
            task: { kind: 'message', text: '请选择座位', escapeActionKey: 'cancel-selection' },
            actions: [
              {
                key: 'cancel-selection',
                label: '取消选择',
                icon: 'close-circle-outline',
                category: 'host',
                press: { kind: 'open', onPress: vi.fn() },
              },
            ],
          }),
        }),
      );
    const room = (isAudioPlaying: boolean) => (
      <TestRoomShell
        model={model(isAudioPlaying)}
        content={{
          kind: 'seats',
          contextHeader: null,
          beforeSeatBoard: <></>,
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const { rerender } = render(room(false));
    const zone = within(screen.getByTestId(TESTIDS.roomActionZone));
    expect(zone.getByText('请选择座位')).toBeVisible();
    expect(zone.getByRole('button', { name: '取消选择' })).toBeVisible();
    expect(
      screen.getByTestId(TESTIDS.actionMessage).closest('.room-board-information'),
    ).not.toBeNull();
    rerender(room(true));
    expect(
      screen.getByTestId(TESTIDS.audioWaitingMessage).closest('.room-board-information'),
    ).not.toBeNull();
    expect(screen.queryByTestId(TESTIDS.actionMessage)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roomActionZone)).not.toBeInTheDocument();
  });

  it.each(['host', 'seated'] as const)(
    'keeps room sharing in the %s menu, not beside the room code or in the action zone',
    async (viewerRole) => {
      const shareRoom = vi.fn();
      render(
        <TestRoomShell
          model={createRoomShellModel(
            shellInput({
              viewer: viewerFor(viewerRole),
              capabilities: {
                ...deniedCapabilities,
                canShareRoom: { isAllowed: true, execute: shareRoom },
              },
              buildHostManagement: () => ({
                task: null,
                actions: [],
              }),
            }),
          )}
          content={{
            kind: 'seats',
            contextHeader: null,
            beforeSeatBoard: <></>,
          }}
          leadingExtraActions={null}
          gameOverlays={null}
        />,
      );
      expect(
        within(screen.getByTestId(TESTIDS.roomHeader)).queryByRole('button', {
          name: '分享房间',
        }),
      ).not.toBeInTheDocument();
      expect(screen.queryByTestId(TESTIDS.roomActionZone)).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
      const menu = within(await screen.findByTestId(TESTIDS.roomMenuSheet));
      fireEvent.click(
        within(roomMenuSection(menu, '房间')).getByRole('button', {
          name: '分享房间',
        }),
      );
      expect(shareRoom).toHaveBeenCalledOnce();
    },
  );

  it('renders the information bar over the element with no action zone', () => {
    renderStage();
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toHaveTextContent('第 2/5 棒');
    expect(screen.getByText('舞台内容')).toBeInTheDocument();
    expect(screen.queryByTestId(TESTIDS.roomActionZone)).not.toBeInTheDocument();
  });

  it('passes a game-owned ranking entry into the information bar', () => {
    renderStage({}, { label: '总排名', isOpen: false, onOpen: vi.fn(), placement: 'details' });
    expect(screen.getByTestId(TESTIDS.roomStageHud)).toContainElement(
      screen.getByRole('button', { name: '总排名' }),
    );
  });

  it('announces the controlled seat without a badge and switches directly between eligible seats', async () => {
    const user = userEvent.setup();
    const execute = vi.fn();
    const onRelease = vi.fn();
    const stage = (current: number | null, allowed = true) => (
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            seatSource: seatSource([
              seatViewModel(0),
              seatViewModel(1, { isBot: true }),
              seatViewModel(2, { isBot: true }),
              seatViewModel(3, { isBot: true, statusBadge: { label: '已交', tone: 'success' } }),
            ]),
            capabilities: allowed
              ? { ...deniedCapabilities, canTakeOverBots: { isAllowed: true, execute } }
              : deniedCapabilities,
            controlledSeat: current === null ? null : { seat: current, onRelease },
          }),
        )}
        content={{
          kind: 'stage',
          element: <p>画板</p>,
          hud: {
            ...HUD,
            roster: {
              chipLabel: '名单',
              title: '本轮玩家',
              sections: {
                kind: 'progress',
                actingSeat: 1,
                groupTitles: { acting: '画手', pending: '等待', done: '已交' },
              },
              pendingLabel: '等待',
            },
          },
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const view = render(stage(null));
    const open = async () => {
      await user.click(screen.getByTestId(TESTIDS.roomMenuButton));
      await user.click(screen.getByTestId(TESTIDS.roomBotEntry));
    };
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName('菜单');
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveTextContent(/^$/);
    await open();
    await user.click(screen.getByRole('button', { name: '返回菜单' }));
    expect(screen.getByTestId(TESTIDS.roomBotEntry)).toHaveFocus();
    await user.click(screen.getByTestId(TESTIDS.roomBotEntry));
    expect(screen.queryByTestId(TESTIDS.roomBotSelect(0))).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roomBotSelect(3))).toBeNull();
    expect(screen.getByTestId(TESTIDS.roomBotSelect(1))).toHaveAccessibleName('接管 2 号');
    await user.click(screen.getByTestId(TESTIDS.roomBotSelect(1)));
    expect(execute).toHaveBeenCalledWith(1);
    view.rerender(stage(1));
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName(
      '菜单，正在接管 2 号位',
    );
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveTextContent(/^$/);
    await open();
    expect(screen.queryByTestId(TESTIDS.roomBotSelect(1))).toBeNull();
    expect(screen.getByText('正在接管 2 号')).toBeVisible();
    expect(within(screen.getByTestId(TESTIDS.roomBotPicker)).getByText('3 号')).toBeVisible();
    expect(screen.getByRole('button', { name: '切换到 3 号' })).toHaveTextContent(/^切换$/);
    await user.click(screen.getByTestId(TESTIDS.roomBotSelect(2)));
    expect(execute).toHaveBeenLastCalledWith(2);
    expect(onRelease).not.toHaveBeenCalled();
    view.rerender(stage(2));
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName(
      '菜单，正在接管 3 号位',
    );
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveTextContent(/^$/);
    await open();
    expect(screen.getByText('正在接管 3 号')).toBeVisible();
    view.rerender(stage(null, false));
    expect(screen.queryByTestId(TESTIDS.roomBotEntry)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roomBotSelect(1))).toBeNull();
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName('菜单');
  });

  it('embeds one shared HUD with a working roster and releases via the menu', async () => {
    const user = userEvent.setup();
    const onRelease = vi.fn();
    render(
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            capabilities: {
              ...deniedCapabilities,
              canTakeOverBots: { isAllowed: true, execute: vi.fn() },
            },
            controlledSeat: { seat: 1, onRelease },
          }),
        )}
        content={{
          kind: 'stage',
          hud: {
            ...HUD,
            rosterPlacement: 'primary',
            roster: {
              chipLabel: '名单 2 人',
              title: '本局玩家',
              sections: {
                kind: 'progress',
                groupTitles: { acting: '行动', pending: '等待', done: '完成' },
                actingSeat: null,
              },
              pendingLabel: '等待',
            },
          },
          element: (renderHud) => (
            <div role="group" aria-label="信息与反馈">
              {renderHud(<p>当前操作提示</p>, 'success')}
            </div>
          ),
        }}
        leadingExtraActions={null}
        gameOverlays={null}
      />,
    );
    const panel = screen.getByRole('group', { name: '信息与反馈' });
    expect(screen.getAllByTestId(TESTIDS.roomStageHud)).toHaveLength(1);
    expect(within(panel).getByTestId(TESTIDS.roomStageHud)).toHaveAttribute('data-embedded');
    const hudSurface = within(panel).getByTestId(TESTIDS.roomStageHud).firstElementChild;
    expect(hudSurface).toHaveClass('room-stage-panel');
    expect(hudSurface).toHaveAttribute('data-tone', 'success');
    expect(panel.querySelectorAll('.room-stage-panel')).toHaveLength(1);
    await user.click(within(panel).getByTestId(TESTIDS.roomStageRosterChip));
    expect(screen.getByTestId(TESTIDS.roomStageRosterSheet)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭本局玩家' }));
    expect(within(panel).queryByTestId(TESTIDS.controlledSeatReleaseButton)).toBeNull();
    await user.click(screen.getByTestId(TESTIDS.roomMenuButton));
    await user.click(screen.getByTestId(TESTIDS.roomBotEntry));
    await user.click(screen.getByTestId(TESTIDS.controlledSeatReleaseButton));
    expect(onRelease).toHaveBeenCalledOnce();
  });

  it('rejects a stage whose host action is not declared for the menu', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      renderStage({
        buildHostManagement: () => ({
          task: null,
          actions: [
            {
              key: 'reveal',
              label: '公布答案',
              icon: 'eye-outline',
              category: 'host',
              press: { kind: 'open', onPress: vi.fn() },
            },
          ],
        }),
      }),
    ).toThrow('werewolf room phase "answering" has host action "reveal" outside the stage menu');
  });

  it('rejects a stage declared as the lobby', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(
        <TestRoomShell
          model={createRoomShellModel(shellInput())}
          content={{ kind: 'stage', hud: HUD, element: <p>舞台内容</p> }}
          round={roomLobby({ label: '开始游戏', occupiedSeats: 2 })}
          leadingExtraActions={null}
          gameOverlays={null}
        />,
      ),
    ).toThrow('werewolf room phase "answering" declares the lobby on a stage');
  });

  it('opens the guide and the configuration from the stage’s menu without remounting the stage', async () => {
    const user = userEvent.setup();
    const onOpenGuide = vi.fn();
    const onOpenConfiguration = vi.fn();
    const stage = (
      <TestRoomShell
        model={createRoomShellModel(shellInput({ viewer: viewerFor('seated') }))}
        content={{
          kind: 'stage',
          hud: HUD,
          element: <input aria-label="舞台输入" />,
        }}
        leadingExtraActions={null}
        directory={{
          main: [],
          guide: buildGuideAction({
            testID: TESTIDS.roomGuideButton('drawguess'),
            onPress: onOpenGuide,
          }),
          strategy: null,
          manual: [],
          openConfiguration: onOpenConfiguration,
        }}
        gameOverlays={null}
      />
    );
    const view = render(stage);
    const input = screen.getByRole('textbox', { name: '舞台输入' });
    await user.type(input, '草稿');
    const entry = screen.getByTestId(TESTIDS.roomMenuButton);
    await user.click(entry);
    await user.click(
      within(await screen.findByTestId(TESTIDS.roomMenuSheet)).getByTestId(
        TESTIDS.roomGuideButton('drawguess'),
      ),
    );
    // A row closes the menu before it acts.
    expect(onOpenGuide).toHaveBeenCalledOnce();
    await user.click(entry);
    await user.click(
      within(await screen.findByTestId(TESTIDS.roomMenuSheet)).getByRole('button', {
        name: '本局配置',
      }),
    );
    expect(onOpenConfiguration).toHaveBeenCalledOnce();
    view.rerender(stage);

    expect(screen.getByRole('textbox', { name: '舞台输入' })).toBe(input);
    expect(input).toHaveValue('草稿');
  });

  it('runs the stage’s restart from the menu and spins the menu key while it submits', async () => {
    const user = userEvent.setup();
    const onAbort = vi.fn(async () => undefined);
    const shell = (isSubmitting: boolean) => (
      <TestRoomShell
        model={createRoomShellModel(
          shellInput({
            // The room's group owns the flight: the key reads it under its own action key.
            commands: testKeyGroup(
              isSubmitting
                ? { inFlight: true, pendingKey: HOST_ACTION_KEYS.restart }
                : IDLE_KEY_GROUP_FLIGHT,
            ),
            buildHostManagement: () => ({
              task: null,
              actions: [
                {
                  key: HOST_ACTION_KEYS.restart,
                  label: '重新开始',
                  icon: 'stop-circle-outline',
                  category: 'danger',
                  confirmation: { title: '重新开始？', tone: 'danger' },
                  stageMenuRole: 'abort',
                  press: {
                    kind: 'submit',
                    submit: commandSubmitKey(HOST_ACTION_KEYS.restart, '重新开始', onAbort),
                  },
                  testID: TESTIDS.restartButton,
                },
              ],
            }),
          }),
        )}
        content={{ kind: 'stage', hud: HUD, element: <p>舞台内容</p> }}
        leadingExtraActions={null}
        gameOverlays={null}
      />
    );
    const { rerender } = render(shell(false));
    const trigger = screen.getByTestId(TESTIDS.roomMenuButton);
    await user.click(trigger);
    await user.click(
      within(await screen.findByTestId(TESTIDS.roomMenuSheet)).getByTestId(TESTIDS.restartButton),
    );
    expect(confirmAction).toHaveBeenCalledWith(
      expect.objectContaining({ label: '重新开始？', tone: 'danger' }),
    );
    expect(onAbort).toHaveBeenCalledOnce();

    rerender(shell(true));
    expect(trigger).toHaveAttribute('aria-busy', 'true');
    rerender(shell(false));
    expect(trigger).toHaveAttribute('aria-busy', 'false');
  });

  it('keeps release but offers no new target without a roster', async () => {
    const user = userEvent.setup();
    renderStage({
      capabilities: {
        ...deniedCapabilities,
        canTakeOverBots: { isAllowed: true, execute: vi.fn() },
      },
      controlledSeat: { seat: 1, onRelease: vi.fn() },
    });
    expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName(
      '菜单，正在接管 2 号位',
    );
    expect(screen.getByTestId(TESTIDS.roomStageHud)).not.toHaveTextContent(/代控|退出/);
    await user.click(screen.getByTestId(TESTIDS.roomMenuButton));
    await user.click(screen.getByTestId(TESTIDS.roomBotEntry));
    expect(screen.getByTestId(TESTIDS.controlledSeatReleaseButton)).toBeVisible();
    expect(screen.queryByTestId(TESTIDS.roomBotSelect(1))).toBeNull();
  });

  it('fails fast when the stage shell model still carries bottom content', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      renderStage({ playerActions: { ...EMPTY_STACK, message: '等待本轮结算' } }),
    ).toThrow(
      'werewolf room phase "answering": stage content cannot carry bottom actions, messages or progress',
    );
  });
});
