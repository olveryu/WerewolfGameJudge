import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { act, renderHook } from '@testing-library/react';

import { useKeyGroup } from '@/components/keyGroup';
import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight, KeyLook } from '@/components/keyPress';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { resolveHostTaskView } from '@/features/room/model/resolveHostTaskView';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import {
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
} from '@/features/room/model/RoomActionZone';
import { buildGuideAction } from '@/features/room/model/roomGuideAction';
import { resolveRoomKeyState } from '@/features/room/model/roomKeyState';
import { buildRoomMenu } from '@/features/room/model/RoomMenu';
import { createWerewolfHostManagement } from '@/games/werewolf/room/createWerewolfHostManagement';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import {
  hostMoveActions,
  hostTaskAction,
  hostTaskBody,
  TEST_ROOM_SCOPE,
} from '@/test-utils/hostTask';
import { assertRoomKeyKind, pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

const deniedCapability = { isAllowed: false as const, reason: '不可用' };
const deniedRoomCapabilities = {
  canConfigureGame: deniedCapability,
  canClearSeats: deniedCapability,
  canFillBots: deniedCapability,
  canShareRoom: deniedCapability,
};

const IDLE_FLIGHT = IDLE_KEY_GROUP_FLIGHT;
const inFlight = (pendingKey: string): KeyGroupFlight => ({ inFlight: true, pendingKey });

function createInput(overrides: Record<string, unknown> = {}) {
  return {
    roomStatus: GameStatus.Unseated,
    panelFlow: { lastNightInfoConfirmed: false },
    isReviewShared: false,
    isPlagueMode: false,
    hasUnviewedOwnRole: false,
    seatedCount: 0,
    viewedCount: 0,
    totalSeats: 9,
    isAudioPlaying: false,
    mvpSeat: null,
    onSelectMvp: vi.fn(),
    canMarkAllBotsViewed: false,
    canMarkAllBotsGroupConfirmed: false,
    capabilities: {
      canConfigureGame: { isAllowed: true as const, execute: vi.fn() },
      canClearSeats: deniedCapability,
      canFillBots: deniedCapability,
      canShareRoom: { isAllowed: true as const, execute: vi.fn() },
    },
    sheriffElection: null,
    onHostControl: vi.fn(),
    hostControlConfirmations: {
      prepareToFlip: { title: '分配角色？' },
      startGame: { title: '开始游戏？' },
      restart: { title: '重新开始？', tone: 'danger' as const },
    },
    onMarkAllBotsViewed: vi.fn(),
    onMarkAllBotsGroupConfirmed: vi.fn(),
    onMusicSettings: vi.fn(),
    onGrantReviewAccess: vi.fn(),
    onLastNightInfo: vi.fn(),
    onLastNightDeaths: vi.fn(),
    lastNightConfirmation: { ask: vi.fn(), submit: vi.fn() },
    announcements: [],
    onAnnouncement: vi.fn(),
    ...overrides,
  };
}

function actionLabels(model: NonNullable<ReturnType<typeof createWerewolfHostManagement>>) {
  return model.actions.map((action) => action.label);
}

it('groups death and later announcements without requiring death acknowledgement for the latter', () => {
  const onAnnouncement = vi.fn();
  const announcement = {
    key: 'crow',
    title: '乌鸦信息',
    timing: 'exileVote' as const,
    timingLabel: '放逐投票时公布',
    message: '昨夜没有诅咒',
  };
  const model = createWerewolfHostManagement(
    createInput({
      roomStatus: GameStatus.Day,
      announcements: [announcement],
      onAnnouncement,
    }),
  );
  expect(model.group).toEqual({
    actionKey: 'last-night-info',
    actionKeys: ['last-night-deaths', 'last-night-announcement:crow'],
  });
  const action = model.actions.find((entry) => entry.key === 'last-night-announcement:crow');
  expect(action?.label).toBe('查看乌鸦信息（放逐投票时公布）');
  assertRoomKeyKind(action, 'ready');
  pressRoomKey(action);
  expect(onAnnouncement).toHaveBeenCalledWith(announcement);
  expect(roomKeyState(model.actions.find((entry) => entry.key === 'grant-review'))?.kind).toBe(
    'blocked',
  );
});

it('prioritizes the host identity and never offers start in plague mode', () => {
  const assigned = createInput({
    roomStatus: GameStatus.Assigned,
    seatedCount: 9,
    viewedCount: 3,
    hasUnviewedOwnRole: true,
  });
  expect(createWerewolfHostManagement(assigned).pendingActionKeys).toEqual([]);
  expect(
    createWerewolfHostManagement({ ...assigned, hasUnviewedOwnRole: false }).pendingActionKeys,
  ).toEqual(['start-game']);
  const plague = createWerewolfHostManagement({ ...assigned, isPlagueMode: true });
  expect(plague.pendingActionKeys).toEqual([]);
  expect(actionLabels(plague)).not.toContain('开始游戏');
  expect(plague.task).toMatchObject({
    kind: 'message',
    text: '3/9 位玩家已查看角色，等待剩余玩家',
  });
});

function createSheriffElection(
  viewOverrides: Partial<SheriffElectionPanelModel['view']> = {},
  callbacks: Partial<Pick<SheriffElectionPanelModel, 'advance' | 'endBySelfDestruct'>> = {},
): SheriffElectionPanelModel {
  return {
    view: {
      phase: 'registration',
      canAdvance: true,
      advanceLabel: '结束报名',
      phaseTitle: '报名上警',
      phaseDescription: '玩家报名上警',
      candidateRecords: null,
      speakingInstruction: null,
      voteProgress: null,
      myBallot: null,
      candidateOptions: [],
      completedRounds: [],
      finalResult: null,
      canRegister: false,
      canCancelRegistration: false,
      canWithdraw: false,
      canVote: false,
      ...viewOverrides,
    },
    remainingSeconds: null,
    register: vi.fn().mockResolvedValue(undefined),
    cancelRegistration: vi.fn().mockResolvedValue(undefined),
    withdraw: vi.fn().mockResolvedValue(undefined),
    vote: vi.fn().mockResolvedValue(undefined),
    voteKey: () => ({
      key: 'sheriff-vote',
      label: '投票',
      action: vi.fn().mockResolvedValue(undefined),
    }),
    advance: vi.fn().mockResolvedValue(undefined),
    endBySelfDestruct: vi.fn(() => Promise.resolve()),
    ...callbacks,
  };
}

describe('createWerewolfHostManagement', () => {
  it.each([GameStatus.Day, GameStatus.Ended])(
    'locks the grant until the night info is read during %s',
    (roomStatus) => {
      const getActions = (confirmed: boolean, shared: boolean) =>
        createWerewolfHostManagement(
          createInput({
            roomStatus,
            panelFlow: { lastNightInfoConfirmed: confirmed },
            isReviewShared: shared,
          }),
        ).actions;
      const initial = getActions(false, false);
      expect(roomKeyState(initial.find((action) => action.key === 'grant-review'))).toMatchObject({
        kind: 'blocked',
        reason: '请先查看昨夜信息',
      });
      // The review is never a host action: its host gating lives in werewolfReview.resolve.
      expect(initial.map((action) => action.key)).not.toContain('review');
      const awaitingGrant = getActions(true, false);
      expect(
        roomKeyState(awaitingGrant.find((action) => action.key === 'grant-review'))?.kind,
      ).toBe('ready');
      // It only opens the seat picker (an open key): pressable while another command runs.
      expect(
        roomKeyState(
          awaitingGrant.find((action) => action.key === 'grant-review'),
          inFlight('other'),
        )?.kind,
      ).toBe('ready');
      expect(
        roomKeyState(getActions(true, true).find((action) => action.key === 'grant-review'))?.kind,
      ).toBe('ready');
    },
  );

  it('only marks the earliest outstanding ended prerequisite', () => {
    const first = createWerewolfHostManagement(createInput({ roomStatus: GameStatus.Ended }));
    expect(first.pendingActionKeys).toEqual(['last-night-info']);
    const grant = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: false,
      }),
    );
    expect(grant.pendingActionKeys).toEqual(['grant-review']);
    const granted = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
      }),
    );
    expect(granted.pendingActionKeys).toEqual([]);
  });

  it.each(['registration', 'candidateSpeech', 'runoffSpeech'] as const)(
    'marks the host election advance, but not other day actions, during %s',
    (phase) => {
      const sheriffElection = createSheriffElection({ phase });
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Day,
          sheriffElection,
        }),
      );
      expect(model.pendingActionKeys).toEqual(['sheriff-advance']);
    },
  );

  it('locks the selected MVP while leaving the terminal flows independent', () => {
    const onSelectMvp = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        mvpSeat: 2,
        onSelectMvp,
      }),
    );
    const actions = model.actions;
    const mvp = actions.find((action) => action.key === 'select-mvp');
    expect(mvp?.label).toBe('本局 MVP：3号');
    expect(roomKeyState(mvp)).toMatchObject({ kind: 'blocked' });
    expect(roomKeyState(actions.find((action) => action.key === 'restart'))).toMatchObject({
      kind: 'ready',
    });
    expect(onSelectMvp).not.toHaveBeenCalled();
  });

  it('routes the ended restart through the host-control channel', () => {
    const onHostControl = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        capabilities: deniedRoomCapabilities,
        onHostControl,
      }),
    );
    const actions = model.actions;
    const restart = actions.find((action) => action.key === 'restart');
    assertRoomKeyKind(restart, 'ready');
    pressRoomKey(restart);
    expect(onHostControl).toHaveBeenCalledWith('restart', HOST_ACTION_KEYS.restart);
  });

  it('includes role assignment and room setup actions', () => {
    const onHostControl = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Seated,
        seatedCount: 9,
        onHostControl,
        capabilities: {
          canConfigureGame: { isAllowed: true as const, execute: vi.fn() },
          canClearSeats: { isAllowed: true as const, execute: vi.fn() },
          canFillBots: { isAllowed: true as const, execute: vi.fn() },
          canShareRoom: { isAllowed: true as const, execute: vi.fn() },
        },
      }),
    );

    expect(model).not.toBeNull();
    expect(actionLabels(model)).toEqual([
      '分配角色',
      '房间设置',
      '填充机器人',
      '清空座位',
      '音乐设置',
    ]);
    const assignRoles = model.actions.find((action) => action.key === 'assign-roles');
    assertRoomKeyKind(assignRoles, 'ready');
    pressRoomKey(assignRoles);
    expect(onHostControl).toHaveBeenCalledWith('prepareToFlip', HOST_ACTION_KEYS.assignRoles);
  });

  it('offers election advance and last-night info as an equal Day choice while both apply', () => {
    const advanceElection = vi.fn(() => Promise.resolve());
    const sheriffElection = createSheriffElection({}, { advance: advanceElection });
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );

    expect(actionLabels(model)).toEqual(['结束报名', '查看昨夜信息', '授权查看复盘', '重新开始']);
    expect(model.task).toMatchObject({
      kind: 'moves',
      moves: [
        { actionKey: 'sheriff-advance', standing: 'awaited' },
        { actionKey: 'last-night-info', standing: 'available' },
        { actionKey: 'grant-review', standing: 'available' },
      ],
    });
    const body = hostTaskBody(model);
    if (body?.kind !== 'moves') throw new Error('Expected a choice task');
    const advance = hostMoveActions(body)[0];
    if (advance === undefined || roomKeyState(advance).kind !== 'ready')
      throw new Error('Expected enabled sheriff advancement');
    expect(advance.confirmation).toEqual({
      title: '结束报名？',
      body: '结束后，未报名的玩家不能再参选。',
    });
    pressRoomKey(advance);
    expect(advanceElection).toHaveBeenCalledTimes(1);
    expect(advanceElection).toHaveBeenCalledWith('sheriff-advance');
  });

  it('keeps grants beside sheriff advancement once the info is confirmed', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        panelFlow: { lastNightInfoConfirmed: true },
        sheriffElection: createSheriffElection(),
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [
        { actionKey: 'sheriff-advance', standing: 'awaited' },
        { actionKey: 'grant-review', standing: 'available' },
      ],
    });
  });

  it('puts self-destruct on the card during speeches: end speech, self-destruct, last-night info', () => {
    const endBySelfDestruct = vi.fn(() => Promise.resolve());
    const sheriffElection = createSheriffElection(
      { phase: 'candidateSpeech', advanceLabel: '结束发言' },
      { endBySelfDestruct },
    );
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.task).toMatchObject({
      kind: 'moves',
      moves: [
        { actionKey: 'sheriff-advance', standing: 'awaited' },
        { actionKey: 'sheriff-self-destruct', standing: 'available' },
        { actionKey: 'last-night-info', standing: 'available' },
        { actionKey: 'grant-review', standing: 'available' },
      ],
    });
    const body = hostTaskBody(model);
    if (body?.kind !== 'moves') throw new Error('Expected a choice task');
    const [selfDestruct] = hostMoveActions(body).slice(1);
    if (selfDestruct === undefined || roomKeyState(selfDestruct).kind !== 'ready')
      throw new Error('Expected enabled self-destruct');
    expect(selfDestruct.category).toBe('danger');
    expect(selfDestruct.confirmation).toMatchObject({
      title: '自爆结束竞选？',
      body: expect.stringContaining('应用不判断或记录自爆次数') as unknown,
      tone: 'danger',
      confirmLabel: '结束竞选',
    });
    pressRoomKey(selfDestruct);
    expect(endBySelfDestruct).toHaveBeenCalledTimes(1);
    expect(endBySelfDestruct).toHaveBeenCalledWith('sheriff-self-destruct');

    const confirmed = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        panelFlow: { lastNightInfoConfirmed: true },
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(confirmed.task).toEqual({
      kind: 'moves',
      moves: [
        { actionKey: 'sheriff-advance', standing: 'awaited' },
        { actionKey: 'sheriff-self-destruct', standing: 'available' },
        { actionKey: 'grant-review', standing: 'available' },
      ],
    });
  });

  it('offers last-night info as the Day task once the election completed, until confirmed', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection: createSheriffElection({
          phase: 'completed',
          canAdvance: false,
          advanceLabel: null,
        }),
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.task).toMatchObject({
      kind: 'moves',
      moves: [{ actionKey: 'last-night-info', standing: 'awaited' }],
    });
  });

  // 先问再看: the host action declares the question; the action zone asks it in place and the
  // menu in a dialog. The election warning only applies while an election can be affected.
  it('declares the last-night info question, with the election warning until the game ends', () => {
    const confirmationIn = (roomStatus: GameStatus) =>
      createWerewolfHostManagement(
        createInput({ roomStatus, capabilities: deniedRoomCapabilities }),
      ).actions.find((action) => action.key === 'last-night-info')?.confirmation;
    expect(confirmationIn(GameStatus.Day)).toEqual({
      title: '查看昨夜信息？',
      body: '昨夜信息可能影响警长竞选。',
      confirmLabel: '查看',
    });
    expect(confirmationIn(GameStatus.Ended)).toEqual({
      title: '查看昨夜信息？',
      confirmLabel: '查看',
    });
  });

  it('declares the advancement confirmation during speech phases too', () => {
    const advanceElection = vi.fn(() => Promise.resolve());
    const sheriffElection = createSheriffElection(
      { phase: 'candidateSpeech', advanceLabel: '结束发言' },
      { advance: advanceElection },
    );
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const advanceAction = model.actions.find((action) => action.key === 'sheriff-advance');

    if (advanceAction === undefined || roomKeyState(advanceAction).kind !== 'ready')
      throw new Error('Expected enabled sheriff advancement');
    expect(advanceAction.confirmation).toEqual({
      title: '结束发言？',
      body: '确认后将推进警长竞选。',
    });
    pressRoomKey(advanceAction);
    expect(advanceElection).toHaveBeenCalledTimes(1);
  });

  it.each(['firstVote', 'runoffVote'] as const)(
    'keeps the vote count out of the host task during %s',
    (phase) => {
      const sheriffElection = createSheriffElection({
        phase,
        canAdvance: false,
        advanceLabel: null,
        voteProgress: { submittedCount: 1, eligibleCount: 3, pendingSeats: [1, 2] },
      });
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Day,
          sheriffElection,
          capabilities: deniedRoomCapabilities,
        }),
      );
      const actions = model.actions;
      expect(actions.map((action) => action.label)).not.toContain('推进竞选');
      expect(actions.find((action) => action.key === 'sheriff-advance')).toBeUndefined();
      expect(model.task).toMatchObject({
        kind: 'moves',
        moves: [
          { actionKey: 'sheriff-self-destruct', standing: 'awaited' },
          { actionKey: 'last-night-info', standing: 'available' },
          { actionKey: 'grant-review', standing: 'available' },
        ],
      });
      expect(model.task).not.toHaveProperty('note');
      const confirmed = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Day,
          panelFlow: { lastNightInfoConfirmed: true },
          sheriffElection,
          capabilities: deniedRoomCapabilities,
        }),
      );
      expect(confirmed.task).toEqual({
        kind: 'moves',
        moves: [
          { actionKey: 'sheriff-self-destruct', standing: 'awaited' },
          { actionKey: 'grant-review', standing: 'available' },
        ],
      });
    },
  );

  it.each(['registration', 'candidateSpeech', 'firstVote', 'runoffSpeech', 'runoffVote'] as const)(
    'opens the grant picker directly from the host task during %s',
    (phase) => {
      const onGrantReviewAccess = vi.fn();
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Day,
          panelFlow: { lastNightInfoConfirmed: true },
          sheriffElection: createSheriffElection({ phase }),
          onGrantReviewAccess,
        }),
      );
      const body = hostTaskBody(model);
      if (body?.kind !== 'moves') throw new Error('Expected the active election choices');
      const grantAction = hostMoveActions(body).find((action) => action.key === 'grant-review');
      assertRoomKeyKind(grantAction, 'ready');
      pressRoomKey(grantAction);
      expect(onGrantReviewAccess).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['candidateSpeech', true],
    ['runoffSpeech', true],
    ['firstVote', true],
    ['runoffVote', true],
    ['result', false],
  ] as const)('shows self-destruct only before the result during %s', (phase, isVisible) => {
    const endBySelfDestruct = vi.fn(() => Promise.resolve());
    const sheriffElection = createSheriffElection(
      { phase, advanceLabel: '推进竞选' },
      { endBySelfDestruct },
    );
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const selfDestructAction = model.actions.find(
      (action) => action.testID === 'sheriff-self-destruct-button',
    );

    if (!isVisible) {
      expect(selfDestructAction).toBeUndefined();
      return;
    }
    assertRoomKeyKind(selfDestructAction, 'ready');
    pressRoomKey(selfDestructAction);
    expect(endBySelfDestruct).toHaveBeenCalledTimes(1);
  });

  it('does not invent a start command for plague mode', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ready,
        isPlagueMode: true,
        capabilities: deniedRoomCapabilities,
      }),
    );

    expect(actionLabels(model)).not.toContain('开始游戏');
    expect(actionLabels(model)).toContain('重新开始');
  });

  // Audio playback lock: while narration plays, flow actions are disabled
  // with the shared lock reason and carry no press handler. The review
  // tools are not exempt: confirming or opening them advances the panel
  // flow, so they lock like every other flow action — on the task card as
  // well as in the sheet.
  it.each([GameStatus.Ongoing, GameStatus.Day])(
    'disables abort during audio playback in %s',
    (roomStatus) => {
      const onHostControl = vi.fn();
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus,
          isAudioPlaying: true,
          capabilities: deniedRoomCapabilities,
          onHostControl,
        }),
      );
      const abortAction = model.actions.find((action) => action.label === '重新开始');
      expect(roomKeyState(abortAction)).toMatchObject({
        kind: 'blocked',
        reason: '语音播报中，请稍候',
      });
      expect(roomKeyState(abortAction)).not.toHaveProperty('onPress');
      expect(onHostControl).not.toHaveBeenCalled();
    },
  );

  it('disables the terminal actions during audio playback in Ended', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        isAudioPlaying: true,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const actions = model.actions;
    for (const key of ['select-mvp', 'restart']) {
      const action = actions.find((entry) => entry.key === key);
      expect(roomKeyState(action)).toMatchObject({ kind: 'blocked', reason: '语音播报中，请稍候' });
      expect(roomKeyState(action)).not.toHaveProperty('onPress');
    }
  });

  it('is not in flight while the info is read; the room runs the confirmation only after 知道了', async () => {
    const ask = vi.fn<(run: () => void) => void>();
    let settle: () => void = () => {
      throw new Error('the confirmation has not been sent');
    };
    const submit = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          settle = () => resolve(true);
        }),
    );
    const action = createWerewolfHostManagement(
      createInput({ roomStatus: GameStatus.Day, lastNightConfirmation: { ask, submit } }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    if (action === undefined) throw new Error('Expected the 查看昨夜信息 key');
    const { result } = renderHook(() => useKeyGroup('房间'));
    const state = resolveRoomKeyState(result.current, action.press);
    if (state.kind !== 'ready') throw new Error(`Expected a ready key, got ${state.kind}`);

    act(() => state.onPress());
    // Reading the info is not work: the room is free and the key idle until 知道了.
    expect(ask).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(result.current.running()).toBeNull();
    expect(result.current.lookOf('last-night-info')).toBe(KeyLook.idle);

    const [run] = ask.mock.calls[0] ?? [];
    if (run === undefined) throw new Error('the view key asked nothing');
    act(() => run());
    expect(submit).toHaveBeenCalledExactlyOnceWith('last-night-info');
    expect(result.current.lookOf('last-night-info')).toBe(KeyLook.busy);
    expect(result.current.lookOf('restart')).toBe(KeyLook.held);

    await act(async () => settle());
    expect(result.current.lookOf('last-night-info')).toBe(KeyLook.idle);
  });

  it('asks with the info first, confirms under the view key on 知道了, and draws it busy then', () => {
    const onLastNightInfo = vi.fn();
    const ask = vi.fn<(run: () => void) => void>();
    const submit = vi.fn(async () => true);
    const ready = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        onLastNightInfo,
        lastNightConfirmation: { ask, submit },
      }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    assertRoomKeyKind(ready, 'ready');
    pressRoomKey(ready);
    // The press only asks (shows the info): nothing is submitted until 知道了.
    expect(ask).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(onLastNightInfo).not.toHaveBeenCalled();
    const [run] = ask.mock.calls[0] ?? [];
    if (run === undefined) throw new Error('the view key asked nothing');
    run();
    expect(submit).toHaveBeenCalledExactlyOnceWith('last-night-info');

    expect(roomKeyState(ready, inFlight('last-night-info'))).toEqual({ kind: 'busy' });

    // Confirmed: viewing sends nothing, so another command in flight does not block it.
    const confirmed = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        onLastNightInfo,
        panelFlow: { lastNightInfoConfirmed: true },
      }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    expect(roomKeyState(confirmed, inFlight('other'))?.kind).toBe('ready');
  });

  it.each([GameStatus.Day, GameStatus.Ended])(
    'locks the review tools during audio playback in %s, on the task card and in the sheet',
    (roomStatus) => {
      const onGrantReviewAccess = vi.fn();
      const onLastNightInfo = vi.fn();
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus,
          isAudioPlaying: true,
          capabilities: deniedRoomCapabilities,
          onGrantReviewAccess,
          onLastNightInfo,
        }),
      );
      const actions = model.actions;
      const expectedActions = ['grant-review', 'last-night-info'];
      for (const key of expectedActions) {
        const action = actions.find((entry) => entry.key === key);
        expect(roomKeyState(action)).toMatchObject({
          kind: 'blocked',
          reason: key === 'last-night-info' ? '语音播报中，请稍候' : '请先查看昨夜信息',
        });
        expect(roomKeyState(action)).not.toHaveProperty('onPress');
      }
      const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
      if (view === null) {
        throw new Error(`Expected a host task during ${roomStatus} audio`);
      }
      expect(roomKeyState(hostTaskAction(model))).toMatchObject({
        kind: 'blocked',
        reason: '语音播报中，请稍候',
      });
      for (const step of view.steps ?? []) {
        expect(step.press).toBeUndefined();
      }
      expect(onGrantReviewAccess).not.toHaveBeenCalled();
      expect(onLastNightInfo).not.toHaveBeenCalled();
    },
  );

  it('locks every choice move, including last-night info, during Day audio with an election running', () => {
    const sheriffElection = createSheriffElection({ phase: 'candidateSpeech' });
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        isAudioPlaying: true,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const body = hostTaskBody(model);
    if (body?.kind !== 'moves') {
      throw new Error('Expected a choice task during Day audio');
    }
    for (const action of hostMoveActions(body)) {
      expect(roomKeyState(action)).toMatchObject({
        kind: 'blocked',
        reason: action.key === 'grant-review' ? '请先查看昨夜信息' : '语音播报中，请稍候',
      });
      expect(roomKeyState(action)).not.toHaveProperty('onPress');
    }
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view === null) {
      throw new Error('Expected a host task view during Day audio');
    }
    for (const step of view.steps ?? []) {
      expect(step.press).toBeUndefined();
    }
  });

  it('draws the in-flight sheriff key busy and holds the other one', () => {
    const flight = inFlight('sheriff-advance');
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        sheriffElection: createSheriffElection({ phase: 'candidateSpeech' }),
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(
      roomKeyState(
        model.actions.find((entry) => entry.key === 'sheriff-advance'),
        flight,
      ),
    ).toEqual({ kind: 'busy' });
    expect(
      roomKeyState(
        model.actions.find((entry) => entry.key === 'sheriff-self-destruct'),
        flight,
      ),
    ).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('keeps 评选 MVP (an open key) pressable while a room command runs and holds restart', () => {
    const flight = inFlight('other');
    const model = createWerewolfHostManagement(
      createInput({ roomStatus: GameStatus.Ended, capabilities: deniedRoomCapabilities }),
    );
    expect(
      roomKeyState(
        model.actions.find((entry) => entry.key === 'select-mvp'),
        flight,
      )?.kind,
    ).toBe('ready');
    expect(
      roomKeyState(
        model.actions.find((entry) => entry.key === 'restart'),
        flight,
      ),
    ).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('disables the sheriff flow actions during audio playback in Day', () => {
    const sheriffElection = createSheriffElection({ phase: 'candidateSpeech' });
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        isAudioPlaying: true,
        sheriffElection,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const actions = model.actions;
    for (const key of ['sheriff-advance', 'sheriff-self-destruct']) {
      const action = actions.find((entry) => entry.key === key);
      expect(roomKeyState(action)).toMatchObject({ kind: 'blocked', reason: '语音播报中，请稍候' });
      expect(roomKeyState(action)).not.toHaveProperty('onPress');
    }
  });

  it('presents the closing step in the ended state and includes result tools', () => {
    const onGrantReviewAccess = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
        capabilities: deniedRoomCapabilities,
        onGrantReviewAccess,
      }),
    );

    expect(actionLabels(model)).toEqual(['评选 MVP', '重新开始', '昨夜信息', '授权查看复盘']);
    const actions = model.actions;
    const grantAction = actions.find((action) => action.key === 'grant-review');
    assertRoomKeyKind(grantAction, 'ready');
    pressRoomKey(grantAction);
    expect(onGrantReviewAccess).toHaveBeenCalledTimes(1);
  });

  it('makes the grant the filled key on the grant step', () => {
    const onGrantReviewAccess = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        capabilities: deniedRoomCapabilities,
        onGrantReviewAccess,
      }),
    );
    expect(model.task).toMatchObject({
      kind: 'moves',
      moves: [
        { actionKey: 'restart', standing: 'available' },
        { actionKey: 'grant-review', standing: 'awaited' },
      ],
    });
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view?.body.kind !== 'moves') throw new Error('Expected the post-game moves');
    const grantAction = hostMoveActions(view.body)[1];
    assertRoomKeyKind(grantAction, 'ready');
    pressRoomKey(grantAction);
    expect(onGrantReviewAccess).toHaveBeenCalledTimes(1);
    expect(view.steps).toBeNull();
  });

  it('leaves the closing step all secondary: grant then restart, both available', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.task).toMatchObject({
      kind: 'moves',
      moves: [
        { actionKey: 'grant-review', standing: 'available' },
        { actionKey: 'restart', standing: 'available' },
      ],
    });
    // The task only references sheet actions: a misspelled key must fail
    // here, not at render time when the card resolves the view.
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view?.body.kind !== 'moves') throw new Error('Expected a choice closing task');
    expect(hostMoveActions(view.body).map((action) => action.key)).toEqual([
      'grant-review',
      'restart',
    ]);
    for (const action of hostMoveActions(view.body)) {
      expect(roomKeyState(action).kind).toBe('ready');
      expect(roomKeyState(action)).toHaveProperty('onPress');
    }
    expect(view.steps).toBeNull();
  });

  it('locks all post-game moves during audio playback', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
        isAudioPlaying: true,
        capabilities: deniedRoomCapabilities,
      }),
    );
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view?.body.kind !== 'moves') throw new Error('Expected a choice closing task');
    expect(hostMoveActions(view.body)).toHaveLength(2);
    for (const action of hostMoveActions(view.body)) {
      expect(roomKeyState(action)).toMatchObject({ kind: 'blocked', reason: '语音播报中，请稍候' });
      expect(roomKeyState(action)).not.toHaveProperty('onPress');
    }
    for (const step of view.steps ?? []) {
      expect(step.press).toBeUndefined();
    }
  });

  describe('console primary', () => {
    it('carries role assignment in the panel from the unseated state on', () => {
      const model = createWerewolfHostManagement(
        createInput({ roomStatus: GameStatus.Unseated, seatedCount: 0, totalSeats: 9 }),
      );
      expect(actionLabels(model)).toContain('分配角色');
      const primary = hostTaskAction(model);
      assertRoomKeyKind(primary, 'blocked');
      expect(roomKeyState(primary)).toEqual({
        kind: 'blocked',
        reason: '座位尚未坐满（还差 9 人）',
      });
    });

    it('blocks role assignment while seats are open', () => {
      const input = createInput({ roomStatus: GameStatus.Seated, seatedCount: 6, totalSeats: 9 });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskAction(model);
      expect(primary).toMatchObject({ key: 'assign-roles', label: '分配角色' });
      assertRoomKeyKind(primary, 'blocked');
      expect(roomKeyState(primary)).toEqual({
        kind: 'blocked',
        reason: '座位尚未坐满（还差 3 人）',
      });
      // The panel action itself is disabled with the seat-count reason:
      // availability lives on the descriptor, not in a dialog gate.
      const assignAction = model.actions.find((action) => action.key === 'assign-roles');
      assertRoomKeyKind(assignAction, 'blocked');
      expect(roomKeyState(assignAction)).toEqual({
        kind: 'blocked',
        reason: '座位尚未坐满（还差 3 人）',
      });
    });

    it('runs role assignment through the host-control channel once every seat is taken', () => {
      const input = createInput({ roomStatus: GameStatus.Seated, seatedCount: 9, totalSeats: 9 });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskAction(model);
      assertRoomKeyKind(primary, 'ready');
      pressRoomKey(primary);
      expect(input.onHostControl).toHaveBeenCalledWith(
        'prepareToFlip',
        HOST_ACTION_KEYS.assignRoles,
      );
    });

    it('offers game start once roles are assigned, except in plague mode', () => {
      const input = createInput({ roomStatus: GameStatus.Ready });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskAction(model);
      expect(primary).toMatchObject({ key: 'start-game', label: '开始游戏' });
      assertRoomKeyKind(primary, 'ready');
      pressRoomKey(primary);
      expect(input.onHostControl).toHaveBeenCalledWith('startGame', HOST_ACTION_KEYS.startGame);

      const plague = createWerewolfHostManagement(
        createInput({ roomStatus: GameStatus.Ready, isPlagueMode: true }),
      );
      expect(hostTaskBody(plague)).toEqual({
        kind: 'message',
        text: '黑死病模式 — 已发牌，请由房主担任真人法官主持后续流程',
        escape: null,
      });
    });

    it('shows the viewing progress as the Assigned task', () => {
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Assigned,
          seatedCount: 9,
          viewedCount: 4,
          totalSeats: 9,
          canMarkAllBotsViewed: true,
        }),
      );
      const primary = hostTaskAction(model);
      expect(primary?.key).toBe('start-game');
      expect(roomKeyState(primary)).toMatchObject({
        kind: 'blocked',
        reason: '4/9 位玩家已查看角色，等待剩余玩家',
      });
      // The sheet start action carries the same sentence as its disabled reason.
      const startAction = model.actions.find((action) => action.key === 'start-game');
      expect(roomKeyState(startAction)).toMatchObject({
        kind: 'blocked',
        reason: '4/9 位玩家已查看角色，等待剩余玩家',
      });
    });

    it('clears the Assigned start reason once every player has viewed', () => {
      const input = createInput({
        roomStatus: GameStatus.Assigned,
        seatedCount: 9,
        viewedCount: 9,
        totalSeats: 9,
      });
      const model = createWerewolfHostManagement(input);
      const startAction = model.actions.find((action) => action.key === 'start-game');
      assertRoomKeyKind(startAction, 'ready');
      const primary = hostTaskAction(model);
      assertRoomKeyKind(primary, 'ready');
      pressRoomKey(primary);
      expect(input.onHostControl).toHaveBeenCalledWith('startGame', HOST_ACTION_KEYS.startGame);
    });

    it('renders the task busy while its own deal is in flight', () => {
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Seated,
          seatedCount: 9,
        }),
      );
      const primary = hostTaskAction(model);
      expect(primary?.key).toBe('assign-roles');
      expect(roomKeyState(primary, inFlight('assign-roles'))).toEqual({ kind: 'busy' });
    });

    it('holds the deal while another room command is in flight', () => {
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Seated,
          seatedCount: 9,
        }),
      );
      const primary = hostTaskAction(model);
      expect(primary?.key).toBe('assign-roles');
      expect(roomKeyState(primary, inFlight('fill-bots'))).toEqual({
        kind: 'blocked',
        reason: COMMAND_IN_FLIGHT_REASON,
      });
    });
  });
});

describe('the last-night keys where the host sees them (action zone, lookup bar, menu)', () => {
  const OTHER_FLIGHT = inFlight('other');

  /** The zone and the menu the shell builds from this host model, with no interaction open. */
  function surfacesOf(model: ReturnType<typeof createWerewolfHostManagement>) {
    const zoneInput: RoomActionZoneInput = {
      gameType: 'werewolf',
      phase: GameStatus.Day,
      stepId: null,
      isHidden: false,
      playerActions: { message: null, progress: null, actions: [], group: null },
      hostManagement: model,
      interaction: null,
      step: null,
      seatHint: null,
      guide: null,
    };
    const zone = buildRoomActionZone(zoneInput);
    const menu = buildRoomMenu({
      playerActions: zoneInput.playerActions,
      hostManagement: model,
      directory: {
        main: [],
        guide: buildGuideAction({ testID: 'guide', onPress: vi.fn() }),
        manual: [],
        openConfiguration: null,
      },
      share: { isAllowed: false, reason: null },
      zoneKeyIds: listRoomZoneKeyIds(zoneInput),
    });
    const keys = [
      ...(zone.kind === 'choices' ? zone.sections.flatMap((section) => section.keys) : []),
      ...(zone.kind === 'absent' ? [] : zone.lookups),
      ...menu.sections.flatMap((section) => section.groups.flatMap((group) => group.rows)),
    ];
    return keys;
  }

  function lastNightKeys(model: ReturnType<typeof createWerewolfHostManagement>) {
    return surfacesOf(model).filter((key) => key.id === 'host:last-night-info');
  }

  it('lets a confirmed 昨夜信息 be pressed while another room command is in flight', () => {
    const onLastNightInfo = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        panelFlow: { lastNightInfoConfirmed: true },
        onLastNightInfo,
      }),
    );
    const keys = lastNightKeys(model);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const state = roomKeyState(key, OTHER_FLIGHT);
      if (state.kind !== 'ready') throw new Error(`Expected a pressable key, got ${state.kind}`);
      state.onPress();
    }
    expect(onLastNightInfo).toHaveBeenCalledTimes(keys.length);
    // The restart command in the same room is held: the flight still reaches command keys.
    expect(
      roomKeyState(
        surfacesOf(model).find((key) => key.id === 'host:restart'),
        OTHER_FLIGHT,
      ),
    ).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('holds an unconfirmed 昨夜信息 while another room command is in flight', () => {
    const keys = lastNightKeys(
      createWerewolfHostManagement(createInput({ roomStatus: GameStatus.Day })),
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(roomKeyState(key, OTHER_FLIGHT)).toEqual({
        kind: 'blocked',
        reason: COMMAND_IN_FLIGHT_REASON,
      });
    }
  });
});

describe('查看昨夜死讯 before the night is confirmed', () => {
  function deathsKey(lastNightInfoConfirmed = false) {
    const action = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        panelFlow: { lastNightInfoConfirmed },
        // A later announcement makes 昨夜信息 a group, whose death key stands on its own.
        announcements: [
          {
            key: 'crow',
            title: '乌鸦信息',
            timing: 'exileVote' as const,
            timingLabel: '放逐投票时公布',
            message: '昨夜没有诅咒',
          },
        ],
      }),
    ).actions.find((entry) => entry.key === 'last-night-deaths');
    if (action === undefined) throw new Error('Expected the 查看昨夜死讯 key');
    return action;
  }

  it('is a command key: busy while its own acknowledgement runs, held while another runs', () => {
    expect(roomKeyState(deathsKey(), inFlight('last-night-deaths'))).toEqual({ kind: 'busy' });
    expect(roomKeyState(deathsKey(), inFlight('other'))).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
    expect(roomKeyState(deathsKey(), IDLE_FLIGHT).kind).toBe('ready');
  });

  it('is a plain view key once confirmed: another command in flight does not hold it', () => {
    expect(roomKeyState(deathsKey(true), inFlight('other')).kind).toBe('ready');
  });
});
