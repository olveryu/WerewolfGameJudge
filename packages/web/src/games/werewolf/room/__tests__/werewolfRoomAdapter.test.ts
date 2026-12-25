import {
  type GameState,
  GameStatus,
  getPresetBoard,
  getWerewolfViewModel,
  PRESET_TEMPLATES,
  projectWerewolfStateForUser,
  type WerewolfViewModel,
} from '@game-judge/game-engine/games/werewolf/public';

import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import { buildRoomActionZone, type RoomZoneKey } from '@/features/room/model/RoomActionZone';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import type { StepInteraction } from '@/features/room/steps/useStepInteraction';
import { createSheriffElectionViewModel } from '@/games/werewolf/room/day/sheriffElectionViewModel';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { assertRoomKeyKind, pressRoomKey, roomKeyState } from '@/test-utils/keyGroup';

import { createWerewolfBoardInfoSections } from '../../boardRoles';
import {
  createWerewolfPlayerActions,
  createWerewolfSeatDataSource,
  createWerewolfStepActionList,
  deriveWerewolfBottomProgress,
  deriveWerewolfSeatCounts,
} from '../werewolfRoomAdapter';
import { createEngineGame } from './harness/engineGame';
import { playBoardNightGame } from './harness/engineNight';

const REVIEW: RoomReviewEntry = { isEnabled: true, onPress: () => {} };
const EMPTY_STEP: StepInteraction = {
  readiness: undefined,
  message: null,
  progress: null,
  completionProgress: null,
  actions: [],
  seatSelection: null,
  onSeatTap: () => false,
  cardPicker: null,
  heading: null,
  interaction: null,
  seatHint: null,
};
const STEP_ACTION: RoomPlayerAction = {
  key: 'choose',
  label: '选择',
  audience: 'participant',
  category: 'player',
  standing: 'awaited',
  press: { kind: 'open', onPress: () => {} },
};

let activeNight: GameState;
beforeAll(() => {
  const preset = PRESET_TEMPLATES.find((candidate) => candidate.name === '预女猎白');
  if (preset === undefined) throw new Error('[FAIL-FAST] Missing room-adapter preset');
  activeNight = createEngineGame(
    preset.name,
    new Map(preset.roles.map((role, seat) => [seat, role])),
  ).getGameState();
});

function actionsFor(
  state: GameState,
  seat: number | null,
  isHost: boolean,
  options: {
    readonly isAudioPlaying?: boolean;
    readonly review?: RoomReviewEntry | null;
    readonly step?: StepInteraction;
  } = {},
) {
  const viewModel = getWerewolfViewModel(state, { seat, isHost });
  return createWerewolfStepActionList({
    viewModel,
    step: options.step ?? EMPTY_STEP,
    isHost,
    effectiveSeat: seat,
    isAudioPlaying: options.isAudioPlaying ?? false,
    review: options.review === undefined ? REVIEW : options.review,
    onViewRole: vi.fn(),
    onPersonalView: vi.fn(),
  });
}

describe('Werewolf seat data source', () => {
  it('marks the real wolf pack and a controlled seat without exposing it to a villager', () => {
    const wolfView = getWerewolfViewModel(activeNight, { seat: 4, isHost: false });
    const source = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(activeNight, activeNight.hostUserId),
      viewModel: wolfView,
      controlledSeat: 2,
      sheriffElectionView: null,
      revision: 1,
    });
    expect(source.count).toBe(12);
    expect(source.getSeat(5).highlight).toBe('danger');
    expect(source.getSeat(2).highlight).toBe('controlled');
    expect(source.getSeat(4).isSelf).toBe(true);
    expect(source.getSeat(5)).toMatchObject({ showLevel: false, decorationsEnabled: false });
    expect(() => source.getSeat(12)).toThrow('out of range');

    const villagerView = getWerewolfViewModel(activeNight, { seat: 0, isHost: true });
    const villagerSource = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(activeNight, activeNight.hostUserId),
      viewModel: villagerView,
      controlledSeat: null,
      sheriffElectionView: null,
      revision: 1,
    });
    expect(villagerSource.getSeat(5).highlight).toBe('none');
  });

  it('renders selected and available seats from the shared selection state', () => {
    const viewModel = getWerewolfViewModel(activeNight, { seat: 4, isHost: false });
    const source = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(activeNight, activeNight.hostUserId),
      viewModel,
      controlledSeat: null,
      sheriffElectionView: null,
      revision: 1,
      seatSelection: {
        selected: [0],
        eligible: [0, 1],
        unavailableReasons: { 2: '不能选择自己' },
      },
    });
    expect(source.getSeat(0).indicators?.selection).toEqual({ kind: 'selected', label: null });
    expect(source.getSeat(1).indicators?.selection).toEqual({ kind: 'available', label: null });
    expect(source.getSeat(2).indicators?.selection).toBeUndefined();
    expect(source.getSeat(2)).toMatchObject({
      isSelectionUnavailable: true,
      disabledReason: '不能选择自己',
    });
  });

  it('shows a real wolf vote to the pack, but not to a non-wolf', () => {
    const preset = PRESET_TEMPLATES.find((candidate) => candidate.name === '预女猎白');
    if (preset === undefined) throw new Error('[FAIL-FAST] Missing room-adapter preset');
    const game = createEngineGame(
      preset.name,
      new Map(preset.roles.map((role, seat) => [seat, role])),
    );
    const current = game.getGameState().nightState?.slice.current;
    if (current == null) throw new Error('[FAIL-FAST] Missing wolf-vote step');
    game.submitStepOrThrow(5, { ...current, actionKey: 'wolfKill', seats: [0] }, 'vote');
    const state = game.getGameState();
    const packView = getWerewolfViewModel(state, { seat: 4, isHost: false });
    const packSource = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(state, state.hostUserId),
      viewModel: packView,
      controlledSeat: null,
      sheriffElectionView: null,
      revision: 1,
    });
    expect(packSource.getSeat(5).statusBadge).toMatchObject({ label: '袭击1号', tone: 'danger' });

    const villagerView = getWerewolfViewModel(state, { seat: 0, isHost: true });
    const villagerSource = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(state, state.hostUserId),
      viewModel: villagerView,
      controlledSeat: null,
      sheriffElectionView: null,
      revision: 1,
    });
    expect(villagerSource.getSeat(5).statusBadge).toBeNull();
  });

  it.each([
    [GameStatus.Unseated, true, true],
    [GameStatus.Seated, true, true],
    [GameStatus.Assigned, false, true],
    [GameStatus.Ready, false, true],
    [GameStatus.Ongoing, false, false],
    [GameStatus.Day, false, false],
    [GameStatus.Ended, false, true],
  ])('shows level and decorations appropriately in %s', (status, showLevel, decorationsEnabled) => {
    const state = { ...activeNight, status };
    const viewModel = getWerewolfViewModel(state, { seat: 0, isHost: true });
    const source = createWerewolfSeatDataSource({
      state: projectWerewolfStateForUser(state, state.hostUserId),
      viewModel,
      controlledSeat: null,
      sheriffElectionView: null,
      revision: 1,
    });
    expect(source.getSeat(0)).toMatchObject({ showLevel, decorationsEnabled });
    expect(source.getSeat(0).isHost).toBe(
      status === GameStatus.Unseated || status === GameStatus.Seated,
    );
    expect(source.getSeat(1).isHost).toBe(false);
  });
});

describe('Werewolf step actions', () => {
  it('shows identity access after dealing and hides it in the lobby', () => {
    expect(actionsFor({ ...activeNight, status: GameStatus.Seated }, 0, false).actions).toEqual([]);
    expect(
      actionsFor({ ...activeNight, status: GameStatus.Assigned }, 0, false).actions,
    ).toMatchObject([{ key: 'viewRole' }]);
  });

  it('groups multiple shared actions and hides all actions during narration', () => {
    const step: StepInteraction = {
      ...EMPTY_STEP,
      actions: [STEP_ACTION, { ...STEP_ACTION, key: 'skip' }],
    };
    const actions = actionsFor(activeNight, 4, false, { step });
    expect(actions.actions.map((action) => action.key)).toEqual(['viewRole']);
    expect(actions.group?.actions.map((action) => action.key)).toEqual(['choose', 'skip']);
    expect(actionsFor(activeNight, 4, false, { step, isAudioPlaying: true })).toEqual({
      actions: [],
      group: null,
    });
  });

  it('shows the shared selection controls without a separate action group', () => {
    const step: StepInteraction = {
      ...EMPTY_STEP,
      actions: [STEP_ACTION],
      seatSelection: { eligible: [0], selected: [], unavailableReasons: {} },
    };
    const projected = actionsFor(activeNight, 4, false, { step });
    expect(projected.actions.map((action) => [action.key, action.standing])).toEqual([
      [STEP_ACTION.key, 'awaited'],
      ['viewRole', 'available'],
    ]);
    expect(projected.group).toBeNull();
  });

  it('preserves host, player, and spectator review access after the night', () => {
    const ended = { ...activeNight, status: GameStatus.Ended };
    expect(actionsFor(ended, 0, true).actions.map((action) => action.key)).toEqual([
      'viewRole',
      'review',
    ]);
    expect(actionsFor(ended, 1, false).actions.map((action) => action.key)).toEqual([
      'viewRole',
      'review',
    ]);
    expect(actionsFor(ended, null, false).actions.map((action) => action.key)).toEqual(['review']);
    expect(() => actionsFor(ended, 1, false, { review: null })).toThrow(
      'Review entry missing in a phase that shows the review',
    );
    expect(actionsFor(ended, null, false, { isAudioPlaying: true }).actions).toEqual([]);
  });

  it('adds the viewer’s personal daytime card between identity and review', () => {
    const view = {
      key: 'maskedMan',
      label: '查看负伤状态',
      prompt: '请在自己发言结束后再查看',
      title: '负伤状态',
      text: '你没有负伤',
    };
    const onPersonalView = vi.fn();
    const list = personalViewList(GameStatus.Ended, view, onPersonalView);

    expect(list.actions.map((action) => action.key)).toEqual([
      'viewRole',
      'personalDaytimeView:maskedMan',
      'review',
    ]);
    expect(list.actions[1]?.label).toBe('查看负伤状态');
    const card = list.actions[1];
    assertRoomKeyKind(card, 'ready');
    pressRoomKey(card);
    expect(onPersonalView).toHaveBeenCalledWith(view);
  });

  it('keeps the identity and personal daytime keys pressable while a room command runs: they only open a view', () => {
    const view = {
      key: 'maskedMan',
      label: '查看负伤状态',
      prompt: '请在自己发言结束后再查看',
      title: '负伤状态',
      text: '你没有负伤',
    };
    const flight = { inFlight: true, pendingKey: 'other-command' };
    const list = personalViewList(GameStatus.Day, view, vi.fn());
    for (const key of ['viewRole', 'personalDaytimeView:maskedMan']) {
      const action = list.actions.find((entry) => entry.key === key);
      expect(roomKeyState(action, flight)?.kind, key).toBe('ready');
    }
  });

  // 用户 2026-12-05 19:46/20:00: an upper-tier key (not a lookup cell, not the menu), tonal by day
  // and secondary once ended, and the same whatever the view reveals: the key's look leaks nothing.
  it('weighs the personal daytime key by phase alone, wounded or not', () => {
    const shapeOf = (status: GameStatus.Day | GameStatus.Ended, text: string) => {
      const view = {
        key: 'maskedMan',
        label: '查看负伤状态',
        prompt: '请在自己发言结束后再查看',
        title: '负伤状态',
        text,
      };
      const { press: _press, ...shape } = personalViewList(status, view, vi.fn()).actions[1]!;
      return shape;
    };
    for (const [status, standing] of [
      [GameStatus.Day, 'emphasized'],
      [GameStatus.Ended, 'available'],
    ] as const) {
      const unwounded = shapeOf(status, '你没有负伤');
      expect(unwounded).toMatchObject({ category: 'player', standing });
      expect(unwounded.slot).toBeUndefined();
      expect(unwounded.confirmation).toBeDefined();
      expect(shapeOf(status, '你已负伤')).toEqual(unwounded);
    }
  });
});

function personalViewList(
  status: GameStatus.Day | GameStatus.Ended,
  view: WerewolfViewModel['personalDaytimeViews'][number],
  onPersonalView: (view: WerewolfViewModel['personalDaytimeViews'][number]) => void,
) {
  const state = { ...activeNight, status };
  return createWerewolfStepActionList({
    viewModel: {
      ...getWerewolfViewModel(state, { seat: 1, isHost: false }),
      personalDaytimeViews: [view],
    },
    step: EMPTY_STEP,
    isHost: false,
    effectiveSeat: 1,
    isAudioPlaying: false,
    review: REVIEW,
    onViewRole: vi.fn(),
    onPersonalView,
  });
}

describe('Werewolf room progress and board information', () => {
  it('keeps the printed roster after dealing, without reordering custom boards', () => {
    const { roles } = getPresetBoard('吹笛者');
    expect(createWerewolfBoardInfoSections(roles.toReversed())).toEqual(
      createWerewolfBoardInfoSections(roles),
    );
    const custom = createWerewolfBoardInfoSections(['hunter', 'witch', 'seer', 'wolf']);
    expect(custom[1].items.map((item) => item.roleId)).toEqual(['hunter', 'witch', 'seer']);
  });

  it('lists the counted villagers before the special role on a four-faction board', () => {
    const sections = createWerewolfBoardInfoSections([
      'piper',
      'villager',
      'seer',
      'wolf',
      'villager',
    ]);
    expect(
      sections.map(({ items }) => items.map(({ displayName, count }) => [displayName, count])),
    ).toEqual([[['狼人', 1]], [['预言家', 1]], [['平民', 2]], [['吹笛者', 1]]]);
  });

  it('derives the active night progress from the real plan', () => {
    const progress = deriveWerewolfBottomProgress(
      projectWerewolfStateForUser(activeNight, activeNight.hostUserId),
    );
    expect(progress?.label).toBe('狼人');
    expect(
      deriveWerewolfBottomProgress(
        projectWerewolfStateForUser(
          { ...activeNight, status: GameStatus.Day },
          activeNight.hostUserId,
        ),
      ),
    ).toBeNull();
  });

  it('groups board roles and counts the seated players', () => {
    const sections = createWerewolfBoardInfoSections(activeNight.templateRoles);
    expect(sections.map((section) => section.title)).toEqual(['狼人', '神职', '村民', '特殊']);
    expect(sections[0]?.items).toEqual([{ roleId: 'wolf', displayName: '狼人', count: 4 }]);
    expect(sections[2]?.items).toEqual([{ roleId: 'villager', displayName: '平民', count: 4 }]);
    expect(
      deriveWerewolfSeatCounts(
        activeNight,
        getWerewolfViewModel(activeNight, { seat: null, isHost: true }),
      ),
    ).toEqual({ seatedCount: 12, viewedCount: 12, totalSeats: 12 });
  });

  it('shows the actor’s countdown through the narration lock', () => {
    const viewModel = getWerewolfViewModel(activeNight, { seat: 4, isHost: false });
    const actions = actionsFor(activeNight, 4, false, { isAudioPlaying: true });
    const playerActions = createWerewolfPlayerActions({
      state: projectWerewolfStateForUser(activeNight, activeNight.hostUserId),
      viewModel,
      isHost: false,
      isAudioPlaying: true,
      actions,
      actionMessage: 'action',
      nightStatusLine: 'countdown',
      isStepActor: true,
      guideMessage: null,
      sheriffElectionPanel: null,
      openSheriffDetails: vi.fn(),
      openSheriffVote: vi.fn(),
    });
    expect(playerActions.message).toBe('countdown');
  });
});

/**
 * The day as the client assembles it (createWerewolfPlayerActions → the election's actions →
 * buildRoomActionZone): 预女猎白 with the masked man at the host's seat 0, the sheriff election on,
 * after a first night and the host's 昨夜信息, with the election still on registration.
 */
function maskedManElectionDayZone(isWounded: boolean) {
  const preset = PRESET_TEMPLATES.find((candidate) => candidate.name === '预女猎白');
  if (preset === undefined) throw new Error('[FAIL-FAST] Missing room-adapter preset');
  const roles = [...preset.roles];
  roles.splice(roles.indexOf('villager'), 1);
  const game = playBoardNightGame(['maskedMan', ...roles], {
    isQuiet: true,
    rules: { isSheriffElectionEnabled: true },
    ...(isWounded ? { choices: { wolfKill: { actionKey: 'wolfKill', seats: [0] } } } : {}),
  });
  while (game.getGameState().isAudioPlaying) game.acknowledgePendingAudioOrThrow('narration');
  game.dispatchAsHostOrThrow(
    { type: 'werewolf.lastNightInfo.confirm', gameSequence: game.getGameState().gameSequence },
    'publish last night',
  );
  const state = game.getGameState();
  if (state.status !== GameStatus.Day || state.sheriffElection?.phase !== 'registration') {
    throw new Error(`[FAIL-FAST] The masked man day is ${state.status}, not on registration`);
  }
  const viewModel = getWerewolfViewModel(state, { seat: 0, isHost: true });
  const view = createSheriffElectionViewModel({
    gameState: projectWerewolfStateForUser(state, state.hostUserId),
    effectiveSeat: 0,
    isHost: true,
  });
  if (view === null) throw new Error('[FAIL-FAST] The masked man day has no election');
  const election: SheriffElectionPanelModel = {
    view,
    deadlineAt: null,
    register: vi.fn(async () => undefined),
    cancelRegistration: vi.fn(async () => undefined),
    withdraw: vi.fn(async () => undefined),
    vote: vi.fn(async () => undefined),
    voteKey: () => ({ key: 'sheriff-vote', label: '投票', action: vi.fn(async () => undefined) }),
    advance: vi.fn(async () => undefined),
    endBySelfDestruct: vi.fn(async () => undefined),
  };
  const playerActions = createWerewolfPlayerActions({
    state: projectWerewolfStateForUser(state, state.hostUserId),
    viewModel,
    isHost: true,
    isAudioPlaying: false,
    actions: actionsFor(state, 0, true),
    actionMessage: null,
    nightStatusLine: null,
    isStepActor: false,
    guideMessage: null,
    sheriffElectionPanel: election,
    openSheriffDetails: vi.fn(),
    openSheriffVote: vi.fn(),
  });
  const zone = buildRoomActionZone({
    gameType: 'werewolf',
    phase: state.status,
    stepId: null,
    isHidden: false,
    playerActions,
    hostManagement: null,
    interaction: null,
    step: null,
    seatHint: null,
    roomLookups: [],
  });
  if (zone.kind !== 'choices') throw new Error(`[FAIL-FAST] The day zone is ${zone.kind}`);
  return { viewModel, zone };
}

describe('Werewolf day: the personal view during the sheriff election', () => {
  // 用户 2026-12-05 19:46/20:00: 查看负伤状态 is an upper-tier key, tonal through the day, and the
  // same key in the same place whatever it reveals.
  it('stands in the upper tier beside the election command, wounded or not', () => {
    const shapeOf = (keys: readonly RoomZoneKey[]) =>
      keys.map(({ id, label, role, confirmation }) => ({
        id,
        label,
        role,
        asksFirst: confirmation !== null,
      }));
    const shapes = [false, true].map((isWounded) => {
      const { viewModel, zone } = maskedManElectionDayZone(isWounded);
      expect(viewModel.personalDaytimeViews.map((view) => view.text)).toEqual([
        isWounded ? '你已负伤，请宣布出局' : '你没有负伤',
      ]);
      return {
        upper: zone.sections.map((section) => shapeOf(section.keys)),
        lookups: zone.lookups.map((key) => key.id),
      };
    });
    const [unwounded, wounded] = shapes;
    // The election's command leads (主流程在左); the personal view asks first (先问再看).
    expect(unwounded?.upper).toEqual([
      [
        { id: 'player:sheriff-register', label: '报名上警', role: 'tonal', asksFirst: true },
        {
          id: 'player:personalDaytimeView:maskedMan',
          label: '查看负伤状态',
          role: 'tonal',
          asksFirst: true,
        },
      ],
    ]);
    expect(unwounded?.lookups).toEqual(['player:viewRole', 'player:review']);
    expect(wounded).toEqual(unwounded);
  });
});
