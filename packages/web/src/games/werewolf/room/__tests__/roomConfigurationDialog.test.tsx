import {
  GameStatus,
  getPresetBoard,
  type RoleId,
  werewolfEngine,
} from '@game-judge/game-engine/games/werewolf/public';
import { STEP_RESULT_ACK_ACTION_KEY } from '@game-judge/game-engine/platform/steps';
import { act, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { boardSnapshot } from '@/games/werewolf/room/__tests__/harness/boardTestUtils';
import { roomMenuDangerSection } from '@/test-utils/roomMenu';
import { sectionByHeading } from '@/test-utils/sectionByHeading';
import { TESTIDS } from '@/testids';

import {
  actorStep,
  click,
  createReactiveWerewolfRoomMock,
  createWerewolfRoomMockFromState,
  mountRoomFor,
  mountWerewolfRoom,
  openRoomMenu,
  pressRoomMenuRow,
} from './harness';
import {
  collectBoardNightScenarios,
  playBoardNight,
  requireBoardNightScenario,
} from './harness/engineNight';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

const nightRoles: readonly RoleId[] = ['wolf', 'seer', 'psychic', 'villager'];
const nightScenarios = collectBoardNightScenarios(
  nightRoles,
  new Map(nightRoles.map((role, seat) => [seat, role])),
);
const seerState = requireBoardNightScenario(nightScenarios, 'seerCheck', 'seerCheck').state;
const pendingSeerState = requireBoardNightScenario(
  nightScenarios,
  'seerCheck',
  STEP_RESULT_ACK_ACTION_KEY,
).state;
const nextStepState = requireBoardNightScenario(
  nightScenarios,
  'psychicCheck',
  'psychicCheck',
).state;

describe('Werewolf room configuration', () => {
  it('uses the engine defaults for a newly created room, not saved form preferences', async () => {
    const state = werewolfEngine.createInitialState(
      { templateRoles: [...getPresetBoard('预女猎白').roles] },
      { roomCode: '1234', hostUserId: 'host', nowMs: 0, commandId: 'create' },
    );
    const view = await mountRoomFor({
      ...actorStep('seerCheck', 'seer', 0),
      gameStateOverrides: { status: GameStatus.Seated, rules: state.rules },
    });
    expect(view.getByText('首日警长竞选').nextElementSibling).toHaveTextContent('开');
    expect(view.getByText('女巫仅首夜可自救').nextElementSibling).toHaveTextContent('关');
  });

  it.each([
    [GameStatus.Seated, true, { isPlagueMode: true }, '关', '关'],
    [GameStatus.Assigned, false, { isPlagueMode: true, witchCanSelfHeal: true }, '关', '开'],
    [
      GameStatus.Ongoing,
      true,
      { isSheriffElectionEnabled: false, witchCanSelfHeal: true },
      '关',
      '开',
    ],
    [
      GameStatus.Ongoing,
      false,
      { isSheriffElectionEnabled: true, witchCanSelfHeal: false },
      '开',
      '关',
    ],
  ] as const)(
    'shows only the public rules in %s (host: %s)',
    async (status, isHost, rules, sheriff, witch) => {
      const view =
        status === GameStatus.Ongoing
          ? await mountWerewolfRoom(
              createWerewolfRoomMockFromState(
                playBoardNight(nightRoles, { rules, isQuiet: true, stopAtStepId: 'seerCheck' }),
                isHost ? 0 : 1,
              ),
            )
          : await mountRoomFor({
              ...actorStep('seerCheck', 'seer', 0),
              isHost,
              gameStateOverrides: { status, rules },
            });
      if (status === GameStatus.Assigned)
        await click(view.getByRole('button', { name: '展开板子' }));
      if (status === GameStatus.Ongoing) {
        if (isHost) await click(view.getByRole('button', { name: '继续游戏' }));
        await click((await openRoomMenu(view)).getByRole('button', { name: '本局配置' }));
      }
      const board =
        status === GameStatus.Ongoing
          ? await view.findByRole('dialog', { name: '本局配置' })
          : view.getByRole('group', { name: /^狼人杀（/ });
      const rows = within(board);
      expect(rows.getAllByRole('term')).toHaveLength(2);
      expect(rows.getByText('首日警长竞选').nextElementSibling).toHaveTextContent(sheriff);
      expect(rows.getByText('女巫仅首夜可自救').nextElementSibling).toHaveTextContent(witch);
      expect(board).not.toHaveTextContent('黑死病');
    },
  );

  it('keeps all four factions and counted roles together in the collapsible piper lobby', async () => {
    const view = await mountRoomFor({
      ...actorStep('seerCheck', 'seer', 0),
      isHost: true,
      gameStateOverrides: {
        status: GameStatus.Seated,
        templateRoles: [...getPresetBoard('吹笛者').roles],
      },
    });
    const status = view.getByTestId(TESTIDS.roomBoardStatus);
    expect(status).toHaveTextContent(/^已入座 12 \/ 12 人\s*可以分配角色$/);
    expect(view.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('可以分配角色');
    expect(view.getByTestId(TESTIDS.roomBoardStatus).querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('werewolf.webp'),
    );
    const board = within(view.getByRole('group', { name: '狼人杀（12人）' }));
    for (const faction of ['狼人', '神职', '村民']) {
      expect(board.getByText(faction)).toBeVisible();
      expect(board.queryByRole('button', { name: faction })).toBeNull();
    }
    expect(board.getByRole('button', { name: '狼人×4' })).toBeVisible();
    expect(board.getByRole('button', { name: '预言家' })).toBeVisible();
    expect(board.getByRole('button', { name: '平民×3' })).toBeVisible();
    expect(board.getByRole('button', { name: '吹笛者' })).toBeVisible();
    await click(board.getByRole('button', { name: '收起板子' }));
    expect(board.queryByRole('button', { name: '吹笛者' })).toBeNull();
    await click(board.getByRole('button', { name: '展开板子' }));
    expect(board.getByRole('button', { name: '吹笛者' })).toBeVisible();
  });

  it.each([
    [GameStatus.Unseated, true],
    [GameStatus.Seated, true],
    [GameStatus.Assigned, true],
    [GameStatus.Ready, true],
    [GameStatus.Ongoing, false],
    [GameStatus.Day, false],
    [GameStatus.Ended, false],
  ] as const)('shows the configuration area only before play in %s', async (status, isPreGame) => {
    const view = await mountRoomFor({
      ...actorStep('seerCheck', 'seer', 0),
      gameStateOverrides: { status },
    });
    expect(view.queryByTestId(TESTIDS.roomGameSummaryTitle) !== null).toBe(isPreGame);
    if (isPreGame) {
      // The public configuration is collapsed once roles are dealt (docs/room-shell-contract.md).
      const dealt = status === GameStatus.Assigned || status === GameStatus.Ready;
      expect(
        within(view.getByTestId(TESTIDS.roomGameSummaryTitle)).getByRole('button'),
      ).toHaveAttribute('aria-expanded', String(!dealt));
    }
    expect(view.queryByTestId(TESTIDS.roomConfigurationButton)).toBeNull();
    const menu = await openRoomMenu(view);
    expect(menu.queryByRole('button', { name: '本局配置' }) !== null).toBe(!isPreGame);
    expect(menu.queryByTestId(TESTIDS.roomShareButton) !== null).toBe(isPreGame);
  });

  it.each([true, false])(
    'shows a night result that arrived under an open dialog while it is still pending: %s',
    async (stillPending) => {
      const mock = createWerewolfRoomMockFromState(seerState, 1);
      const view = await mountWerewolfRoom(mock);
      await click((await openRoomMenu(view)).getByRole('button', { name: '本局配置' }));
      const board = within(await view.findByRole('dialog', { name: '本局配置' }));
      act(() =>
        mock.session.publishRoom(
          boardSnapshot(
            { ...pendingSeerState, roster: mock.state.roster, hostUserId: mock.state.hostUserId },
            2,
          ),
        ),
      );
      if (!stillPending) {
        act(() =>
          mock.session.publishRoom(
            boardSnapshot(
              { ...nextStepState, roster: mock.state.roster, hostUserId: mock.state.hostUserId },
              3,
            ),
          ),
        );
      }
      await click(board.getByRole('button', { name: '关闭详情' }));
      if (stillPending) {
        expect(await view.findByTestId(TESTIDS.roomActionZoneAcknowledge)).toBeVisible();
      } else {
        expect(view.queryByTestId(TESTIDS.roomActionZoneAcknowledge)).not.toBeInTheDocument();
      }
      expect(mock.dispatch).not.toHaveBeenCalled();
    },
  );
  it('keeps an edited suggestion draft open and blocks submission after dealing', async () => {
    const reactive = createReactiveWerewolfRoomMock({
      ...actorStep('seerCheck', 'seer', 0),
      gameStateOverrides: { status: GameStatus.Unseated },
    });
    const view = await mountWerewolfRoom(reactive.mock);
    await pressRoomMenuRow(view, '我来建议');
    const editor = within(await view.findByRole('dialog', { name: '我来建议' }));
    await click(editor.getByRole('button', { name: /选择板子/ }));
    // The picker is a step pushed inside the same sheet; its back key returns to the draft.
    await view.findByRole('heading', { level: 2, name: '选择板子' });
    const picker = within(sectionByHeading(view, { level: 2, name: '选择板子' }));
    expect(picker.getByRole('button', { name: '搜索' })).toBeVisible();
    await click(picker.getByRole('button', { name: '返回' }));
    await waitFor(() =>
      expect(view.queryByRole('heading', { level: 2, name: '选择板子' })).toBeNull(),
    );
    await click(editor.getByRole('button', { name: '清空角色' }));
    expect(editor.getByText('0人')).toBeVisible();
    act(() =>
      reactive.simulateStateUpdate({ gameStateOverrides: { status: GameStatus.Assigned } }),
    );
    expect(editor.getByText('0人')).toBeVisible();
    expect(editor.getByText(/本局建议已结束/)).toHaveAttribute('role', 'status');
    expect(editor.getByRole('button', { name: '提交建议' })).toBeDisabled();
    expect(reactive.mock.dispatch).not.toHaveBeenCalled();
  });

  it('keeps an open suggestion list visible but not editable when roles are dealt', async () => {
    const boardNominations = {
      sender: { userId: 'sender', displayName: '测试玩家', roles: ['seer' as const], upvoters: [] },
    };
    const reactive = createReactiveWerewolfRoomMock({
      ...actorStep('seerCheck', 'seer', 0),
      gameStateOverrides: { status: GameStatus.Unseated, boardNominations },
    });
    const view = await mountWerewolfRoom(reactive.mock);
    await pressRoomMenuRow(view, /查看建议/);
    const list = within(await view.findByRole('dialog', { name: /板子建议/ }));
    expect(list.getByRole('button', { name: '点赞' })).toBeEnabled();
    act(() =>
      reactive.simulateStateUpdate({
        gameStateOverrides: { status: GameStatus.Assigned, boardNominations },
      }),
    );
    expect(list.getByText(/本局建议已结束/)).toHaveAttribute('role', 'status');
    expect(list.getByRole('button', { name: '点赞' })).toBeDisabled();
    await click(list.getByRole('button', { name: '关闭详情' }));
    expect(
      (await openRoomMenu(view)).queryByRole('button', { name: /查看建议/ }),
    ).not.toBeInTheDocument();
  });
  it.each([GameStatus.Day, GameStatus.Ended])(
    'saves notes when the %s dialog closes',
    async (status) => {
      const view = await mountRoomFor({
        ...actorStep('seerCheck', 'seer', 0),
        gameStateOverrides: { status },
      });
      await pressRoomMenuRow(view, '笔记');
      const dialog = within(await view.findByRole('dialog', { name: '笔记' }));
      const notes = dialog.getByRole('textbox', { name: '投票记录' });
      const user = userEvent.setup();
      await user.clear(notes);
      await user.type(notes, '2号投给3号');
      await click(dialog.getByRole('button', { name: '关闭详情' }));
      await pressRoomMenuRow(view, '笔记');
      expect(
        within(await view.findByRole('dialog', { name: '笔记' })).getByRole('textbox', {
          name: '投票记录',
        }),
      ).toHaveValue('2号投给3号');
    },
  );

  it('reads the shared encyclopedia from the menu, which offers no notes at night', async () => {
    const view = await mountRoomFor(actorStep('seerCheck', 'seer', 0));
    const menu = await openRoomMenu(view);
    expect(menu.queryByRole('button', { name: '笔记' })).not.toBeInTheDocument();
    await click(menu.getByTestId(TESTIDS.roomEncyclopediaButton));
    const dialog = within(await view.findByRole('dialog', { name: '狼人杀玩法' }));
    expect(dialog.getByRole('tab', { name: '本局' })).toHaveAttribute('aria-selected', 'true');
    await click(dialog.getByRole('tab', { name: '完整规则' }));
    expect(dialog.getByText('胜负目标')).toBeVisible();
    expect(dialog.getByRole('tab', { name: /角色/ })).toBeVisible();
    await click(dialog.getByRole('button', { name: '关闭详情' }));
    expect(view.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
  });

  it('opens the read-only board from the menu and keeps it under role details', async () => {
    const view = await mountRoomFor(actorStep('seerCheck', 'seer', 0));
    expect(view.queryByRole('button', { name: '展开板子' })).not.toBeInTheDocument();

    await click((await openRoomMenu(view)).getByRole('button', { name: '本局配置' }));
    const board = within(await view.findByRole('dialog', { name: '本局配置' }));
    await click(board.getByRole('button', { name: '预言家' }));
    const role = within(await view.findByRole('dialog', { name: '预言家' }));
    await click(role.getByTestId(TESTIDS.roleIntroCloseButton));

    expect(board.getByRole('button', { name: '预言家' })).toBeVisible();
    expect(board.queryByRole('button', { name: /建议/ })).not.toBeInTheDocument();
    await click(board.getByRole('button', { name: '关闭详情' }));
    await waitFor(() =>
      expect(view.queryByRole('dialog', { name: '本局配置' })).not.toBeInTheDocument(),
    );
  });

  it('keeps only identity in the lookup bar beside the seat pick', async () => {
    const view = await mountWerewolfRoom(createWerewolfRoomMockFromState(seerState, 1));
    expect(view.getByTestId(TESTIDS.actionMessage)).toHaveTextContent('预言家行动');
    expect(view.getByTestId(TESTIDS.roomActionZone)).toHaveTextContent('点选座位查验');
    const lookups = within(view.getByTestId(TESTIDS.roomActionZoneLookups));
    expect(lookups.getAllByRole('button').map((key) => key.textContent)).toEqual(['查看身份']);
    const rows = (await openRoomMenu(view)).getAllByRole('button').map((row) => row.textContent);
    expect(rows).not.toContain('查看身份');
    expect(rows).toContain('本局配置');
  });

  it('offers the host the restart in the menu’s danger section at night', async () => {
    const view = await mountRoomFor({ ...actorStep('seerCheck', 'seer', 0), isHost: true });
    await click(view.getByRole('button', { name: '继续游戏' }));
    const menu = await openRoomMenu(view);
    const danger = within(roomMenuDangerSection(menu, '重新开始'));
    expect(danger.getByRole('button', { name: '重新开始' })).toBeVisible();
    expect(view.getByTestId(TESTIDS.roomConfigurationButton)).toBeVisible();
  });
});
