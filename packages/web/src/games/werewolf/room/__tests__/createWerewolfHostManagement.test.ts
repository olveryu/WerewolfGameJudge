import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';

import {
  HOST_ACTION_KEYS,
  type RoomCommandFlight,
} from '@/features/room/model/hostManagementActions';
import { resolveHostTaskView } from '@/features/room/model/resolveHostTaskView';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import type { RoomCapability } from '@/features/room/model/RoomCapabilities';
import { createWerewolfHostManagement } from '@/games/werewolf/room/createWerewolfHostManagement';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { hostChoiceActions, hostTaskBody, TEST_ROOM_SCOPE } from '@/test-utils/hostTask';

const deniedCapability: RoomCapability = { isAllowed: false, reason: '不可用' };
const deniedRoomCapabilities = {
  canConfigureGame: deniedCapability,
  canClearSeats: deniedCapability,
  canFillBots: deniedCapability,
  canShareRoom: deniedCapability,
};

const IDLE_FLIGHT: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };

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
    flight: IDLE_FLIGHT,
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
    review: { isEnabled: true as const, onPress: vi.fn() },
    onGrantReviewAccess: vi.fn(),
    onLastNightInfo: vi.fn(),
    onLastNightDeaths: vi.fn(),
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
  if (action?.state.kind !== 'ready') throw new Error('Announcement must be available');
  action.state.onPress();
  expect(onAnnouncement).toHaveBeenCalledWith(announcement);
  expect(model.actions.find((entry) => entry.key === 'grant-review')?.state.kind).toBe('blocked');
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
  flight: RoomCommandFlight = IDLE_FLIGHT,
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
    flight,
    register: vi.fn().mockResolvedValue(undefined),
    cancelRegistration: vi.fn().mockResolvedValue(undefined),
    withdraw: vi.fn().mockResolvedValue(undefined),
    vote: vi.fn().mockResolvedValue(undefined),
    voteKey: () => ({ loading: false, disabled: false, onClick: vi.fn() }),
    advance: vi.fn().mockResolvedValue(undefined),
    endBySelfDestruct: vi.fn(() => Promise.resolve()),
    ...callbacks,
  };
}

describe('createWerewolfHostManagement', () => {
  it.each([GameStatus.Day, GameStatus.Ended])(
    'locks host review and authorization in sequence during %s',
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
      expect(initial.find((action) => action.key === 'grant-review')).toMatchObject({
        state: { kind: 'blocked', reason: '请先查看昨夜信息' },
      });
      expect(initial.find((action) => action.key === 'review')).toMatchObject({
        state: { kind: 'blocked', reason: '请先查看昨夜信息' },
      });
      const awaitingGrant = getActions(true, false);
      expect(awaitingGrant.find((action) => action.key === 'grant-review')?.state.kind).toBe(
        'ready',
      );
      expect(awaitingGrant.find((action) => action.key === 'review')).toMatchObject({
        state: { kind: 'blocked', reason: '请先授权至少一名玩家' },
      });
      expect(getActions(true, true).find((action) => action.key === 'review')?.state.kind).toBe(
        'ready',
      );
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
    const pendingReview = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true, reviewCompleted: false },
        isReviewShared: true,
        review: { isEnabled: true, isPending: true, onPress: vi.fn() },
      }),
    );
    expect(pendingReview.pendingActionKeys).toEqual(['review']);
    const revoked = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true, reviewCompleted: true },
        isReviewShared: false,
        review: { isEnabled: true, onPress: vi.fn() },
      }),
    );
    expect(revoked.pendingActionKeys).toEqual(['grant-review']);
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
    expect(actions.find((action) => action.key === 'select-mvp')).toMatchObject({
      label: '本局 MVP：3号',
      state: { kind: 'blocked' },
    });
    expect(actions.find((action) => action.key === 'restart')).toMatchObject({
      state: { kind: 'ready' },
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
    if (restart?.state.kind !== 'ready') throw new Error('Expected restart enabled');
    restart.state.onPress();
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
    if (assignRoles?.state.kind !== 'ready') throw new Error('Expected enabled role assignment');
    assignRoles.state.onPress();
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

    expect(actionLabels(model)).toEqual([
      '结束报名',
      '本局复盘',
      '查看昨夜信息',
      '授权玩家查看',
      '重新开始',
    ]);
    expect(model.task).toMatchObject({
      kind: 'choice',
      primaryKey: 'sheriff-advance',
      secondaryKeys: ['last-night-info', 'grant-review'],
    });
    const body = hostTaskBody(model);
    if (body?.kind !== 'choice') throw new Error('Expected a choice task');
    const advance = body.primary;
    if (advance?.state.kind !== 'ready') throw new Error('Expected enabled sheriff advancement');
    expect(advance.confirmation).toEqual({
      title: '结束报名？',
      body: '结束后，未报名的玩家不能再参选。',
    });
    advance.state.onPress();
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
      kind: 'choice',
      primaryKey: 'sheriff-advance',
      secondaryKeys: ['grant-review'],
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
      kind: 'choice',
      primaryKey: 'sheriff-advance',
      secondaryKeys: ['sheriff-self-destruct', 'last-night-info', 'grant-review'],
    });
    const body = hostTaskBody(model);
    if (body?.kind !== 'choice') throw new Error('Expected a choice task');
    const [selfDestruct] = body.secondaries;
    if (selfDestruct?.state.kind !== 'ready') throw new Error('Expected enabled self-destruct');
    expect(selfDestruct.category).toBe('danger');
    expect(selfDestruct.confirmation).toMatchObject({
      title: '自爆结束竞选？',
      body: expect.stringContaining('应用不判断或记录自爆次数') as unknown,
      tone: 'danger',
      confirmLabel: '结束竞选',
    });
    selfDestruct.state.onPress();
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
      kind: 'choice',
      primaryKey: 'sheriff-advance',
      secondaryKeys: ['sheriff-self-destruct', 'grant-review'],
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
      kind: 'action',
      actionKey: 'last-night-info',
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

    if (advanceAction?.state.kind !== 'ready')
      throw new Error('Expected enabled sheriff advancement');
    expect(advanceAction.confirmation).toEqual({
      title: '结束发言？',
      body: '确认后将推进警长竞选。',
    });
    advanceAction.state.onPress();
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
        kind: 'choice',
        primaryKey: 'sheriff-self-destruct',
        secondaryKeys: ['last-night-info', 'grant-review'],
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
        kind: 'choice',
        primaryKey: 'sheriff-self-destruct',
        secondaryKeys: ['grant-review'],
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
      if (body?.kind !== 'choice') throw new Error('Expected the active election choices');
      const grantAction = hostChoiceActions(body).find((action) => action.key === 'grant-review');
      if (grantAction?.state.kind !== 'ready') throw new Error('Expected enabled election grant');
      grantAction.state.onPress();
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
    if (selfDestructAction?.state.kind !== 'ready') {
      throw new Error(`Expected enabled self-destruct action during ${phase}`);
    }
    selfDestructAction.state.onPress();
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
      expect(abortAction).toMatchObject({
        state: { kind: 'blocked', reason: '语音播报中，请稍候' },
      });
      expect(abortAction?.state).not.toHaveProperty('onPress');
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
      expect(action).toMatchObject({ state: { kind: 'blocked', reason: '语音播报中，请稍候' } });
      expect(action?.state).not.toHaveProperty('onPress');
    }
  });

  it('hands the last-night view key its action key and draws it busy while that confirmation runs', () => {
    const onLastNightInfo = vi.fn();
    const ready = createWerewolfHostManagement(
      createInput({ roomStatus: GameStatus.Day, onLastNightInfo }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    if (ready?.state.kind !== 'ready') throw new Error('Expected a ready last-night-info key');
    ready.state.onPress();
    expect(onLastNightInfo).toHaveBeenCalledExactlyOnceWith('last-night-info');

    const busy = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        onLastNightInfo,
        flight: { isSubmitting: true, pendingActionKey: 'last-night-info' },
      }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    expect(busy?.state).toEqual({ kind: 'busy' });

    // Confirmed: viewing sends nothing, so another command in flight does not block it.
    const confirmed = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        onLastNightInfo,
        panelFlow: { lastNightInfoConfirmed: true },
        flight: { isSubmitting: true, pendingActionKey: 'other' },
      }),
    ).actions.find((entry) => entry.key === 'last-night-info');
    expect(confirmed?.state.kind).toBe('ready');
  });

  it.each([GameStatus.Day, GameStatus.Ended])(
    'locks the review tools during audio playback in %s, on the task card and in the sheet',
    (roomStatus) => {
      const openReview = vi.fn();
      const onGrantReviewAccess = vi.fn();
      const onLastNightInfo = vi.fn();
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus,
          isAudioPlaying: true,
          capabilities: deniedRoomCapabilities,
          review: { isEnabled: true, onPress: openReview },
          onGrantReviewAccess,
          onLastNightInfo,
        }),
      );
      const actions = model.actions;
      const expectedActions = ['review', 'grant-review', 'last-night-info'];
      for (const key of expectedActions) {
        const action = actions.find((entry) => entry.key === key);
        expect(action).toMatchObject({
          state: {
            kind: 'blocked',
            reason: key === 'last-night-info' ? '语音播报中，请稍候' : '请先查看昨夜信息',
          },
        });
        expect(action?.state).not.toHaveProperty('onPress');
      }
      const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
      if (view === null) {
        throw new Error(`Expected a host task during ${roomStatus} audio`);
      }
      expect(hostTaskBody(model)).toMatchObject({
        kind: 'action',
        action: { state: { kind: 'blocked', reason: '语音播报中，请稍候' } },
      });
      for (const step of view.steps ?? []) {
        expect(step.onPress).toBeUndefined();
      }
      expect(openReview).not.toHaveBeenCalled();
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
    if (body?.kind !== 'choice') {
      throw new Error('Expected a choice task during Day audio');
    }
    for (const action of hostChoiceActions(body)) {
      expect(action).toMatchObject({
        state: {
          kind: 'blocked',
          reason: action.key === 'grant-review' ? '请先查看昨夜信息' : '语音播报中，请稍候',
        },
      });
      expect(action.state).not.toHaveProperty('onPress');
    }
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view === null) {
      throw new Error('Expected a host task view during Day audio');
    }
    for (const step of view.steps ?? []) {
      expect(step.onPress).toBeUndefined();
    }
  });

  it('draws the in-flight sheriff key busy and holds the other one', () => {
    const flight = { isSubmitting: true, pendingActionKey: 'sheriff-advance' };
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Day,
        flight,
        sheriffElection: createSheriffElection({ phase: 'candidateSpeech' }, {}, flight),
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.actions.find((entry) => entry.key === 'sheriff-advance')?.state).toEqual({
      kind: 'busy',
    });
    expect(model.actions.find((entry) => entry.key === 'sheriff-self-destruct')?.state).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('draws 评选 MVP busy while the pick is in flight and holds restart', () => {
    const flight = { isSubmitting: true, pendingActionKey: 'select-mvp' };
    const model = createWerewolfHostManagement(
      createInput({ roomStatus: GameStatus.Ended, flight, capabilities: deniedRoomCapabilities }),
    );
    expect(model.actions.find((entry) => entry.key === 'select-mvp')?.state).toEqual({
      kind: 'busy',
    });
    expect(model.actions.find((entry) => entry.key === 'restart')?.state).toEqual({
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
      expect(action).toMatchObject({ state: { kind: 'blocked', reason: '语音播报中，请稍候' } });
      expect(action?.state).not.toHaveProperty('onPress');
    }
  });

  it('presents the terminal double-key in the ended state and includes result tools', () => {
    const openReview = vi.fn();
    const onGrantReviewAccess = vi.fn();
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
        capabilities: deniedRoomCapabilities,
        review: { isEnabled: true, onPress: openReview },
        onGrantReviewAccess,
      }),
    );

    expect(actionLabels(model)).toEqual([
      '评选 MVP',
      '重新开始',
      '本局复盘',
      '查看昨夜信息',
      '授权玩家查看',
    ]);
    const actions = model.actions;
    const reviewAction = actions.find((action) => action.key === 'review');
    if (reviewAction?.state.kind !== 'ready') throw new Error('Expected enabled post-game review');
    reviewAction.state.onPress();
    expect(openReview).toHaveBeenCalledTimes(1);
    const grantAction = actions.find((action) => action.key === 'grant-review');
    if (grantAction?.state.kind !== 'ready') throw new Error('Expected enabled post-game grant');
    grantAction.state.onPress();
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
      kind: 'choice',
      primaryKey: 'grant-review',
      secondaryKeys: ['review', 'restart'],
    });
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view?.body.kind !== 'choice') throw new Error('Expected the post-game choices');
    const grantAction = view.body.primary;
    if (grantAction?.state.kind !== 'ready') throw new Error('Expected enabled post-game grant');
    grantAction.state.onPress();
    expect(onGrantReviewAccess).toHaveBeenCalledTimes(1);
    expect(view.steps).toBeNull();
  });

  it('makes the review the filled key on the closing step, with the grant step revisitable', () => {
    const model = createWerewolfHostManagement(
      createInput({
        roomStatus: GameStatus.Ended,
        panelFlow: { lastNightInfoConfirmed: true },
        isReviewShared: true,
        capabilities: deniedRoomCapabilities,
      }),
    );
    expect(model.task).toMatchObject({
      kind: 'choice',
      primaryKey: 'review',
      secondaryKeys: ['grant-review', 'restart'],
    });
    // The task only references sheet actions: a misspelled key must fail
    // here, not at render time when the card resolves the view.
    const view = resolveHostTaskView(model, TEST_ROOM_SCOPE);
    if (view?.body.kind !== 'choice') throw new Error('Expected a choice closing task');
    expect(hostChoiceActions(view.body).map((action) => action.key)).toEqual([
      'review',
      'grant-review',
      'restart',
    ]);
    for (const action of hostChoiceActions(view.body)) {
      expect(action.state.kind).toBe('ready');
      expect(action.state).toHaveProperty('onPress');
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
    if (view?.body.kind !== 'choice') throw new Error('Expected a choice closing task');
    expect(hostChoiceActions(view.body)).toHaveLength(3);
    for (const action of hostChoiceActions(view.body)) {
      expect(action).toMatchObject({
        state: { kind: 'blocked', reason: '语音播报中，请稍候' },
      });
      expect(action.state).not.toHaveProperty('onPress');
    }
    for (const step of view.steps ?? []) {
      expect(step.onPress).toBeUndefined();
    }
  });

  it('fails fast when a Day or Ended host has no review entry', () => {
    expect(() =>
      createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Ended,
          review: null,
          capabilities: deniedRoomCapabilities,
        }),
      ),
    ).toThrow('[FAIL-FAST] Werewolf Ended host has no review entry');
  });

  describe('console primary', () => {
    it('carries role assignment in the panel from the unseated state on', () => {
      const model = createWerewolfHostManagement(
        createInput({ roomStatus: GameStatus.Unseated, seatedCount: 0, totalSeats: 9 }),
      );
      expect(actionLabels(model)).toContain('分配角色');
      const primary = hostTaskBody(model);
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'blocked')
        throw new Error('Expected a blocked console primary');
      expect(primary.action.state.reason).toBe('座位尚未坐满（还差 9 人）');
    });

    it('blocks role assignment while seats are open', () => {
      const input = createInput({ roomStatus: GameStatus.Seated, seatedCount: 6, totalSeats: 9 });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskBody(model);
      expect(primary).toMatchObject({ action: { key: 'assign-roles', label: '分配角色' } });
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'blocked')
        throw new Error('Expected a blocked console primary');
      expect(primary.action.state.reason).toBe('座位尚未坐满（还差 3 人）');
      // The panel action itself is disabled with the seat-count reason:
      // availability lives on the descriptor, not in a dialog gate.
      const assignAction = model.actions.find((action) => action.key === 'assign-roles');
      if (assignAction?.state.kind !== 'blocked')
        throw new Error('Expected a disabled panel action');
      expect(assignAction.state.reason).toBe('座位尚未坐满（还差 3 人）');
    });

    it('runs role assignment through the host-control channel once every seat is taken', () => {
      const input = createInput({ roomStatus: GameStatus.Seated, seatedCount: 9, totalSeats: 9 });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskBody(model);
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'ready')
        throw new Error('Expected a ready console primary');
      primary.action.state.onPress();
      expect(input.onHostControl).toHaveBeenCalledWith(
        'prepareToFlip',
        HOST_ACTION_KEYS.assignRoles,
      );
    });

    it('offers game start once roles are assigned, except in plague mode', () => {
      const input = createInput({ roomStatus: GameStatus.Ready });
      const model = createWerewolfHostManagement(input);
      const primary = hostTaskBody(model);
      expect(primary).toMatchObject({ action: { key: 'start-game', label: '开始游戏' } });
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'ready')
        throw new Error('Expected a ready console primary');
      primary.action.state.onPress();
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
      expect(hostTaskBody(model)).toMatchObject({
        kind: 'action',
        action: {
          key: 'start-game',
          state: { kind: 'blocked', reason: '4/9 位玩家已查看角色，等待剩余玩家' },
        },
      });
      // The sheet start action carries the same sentence as its disabled reason.
      const startAction = model.actions.find((action) => action.key === 'start-game');
      expect(startAction).toMatchObject({
        state: { kind: 'blocked', reason: '4/9 位玩家已查看角色，等待剩余玩家' },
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
      if (startAction?.state.kind !== 'ready') {
        throw new Error('Expected an enabled start action once all players viewed');
      }
      const primary = hostTaskBody(model);
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'ready')
        throw new Error('Expected a ready console primary');
      primary.action.state.onPress();
      expect(input.onHostControl).toHaveBeenCalledWith('startGame', HOST_ACTION_KEYS.startGame);
    });

    it('renders the task busy while its own deal is in flight', () => {
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Seated,
          seatedCount: 9,
          flight: { isSubmitting: true, pendingActionKey: 'assign-roles' },
        }),
      );
      expect(hostTaskBody(model)).toMatchObject({
        kind: 'action',
        action: { key: 'assign-roles', state: { kind: 'busy' } },
      });
    });

    it('holds the deal while another room command is in flight', () => {
      const model = createWerewolfHostManagement(
        createInput({
          roomStatus: GameStatus.Seated,
          seatedCount: 9,
          flight: { isSubmitting: true, pendingActionKey: 'fill-bots' },
        }),
      );
      expect(hostTaskBody(model)).toMatchObject({
        kind: 'action',
        action: {
          key: 'assign-roles',
          state: { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
        },
      });
    });
  });
});
