/**
 * Every (status × viewer) cell of WEREWOLF_GUIDANCE_MATRIX holds against
 * the real assembly: engine projection → shared step → bottom layout →
 * bottom actions → shell model. The probed viewer is never the actor
 * (actors read the schema action sentence instead — same cell).
 */
import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { projectWerewolfStateForUser } from '@game-judge/game-engine/games/werewolf/public';
import {
  GameStatus,
  getPlayerCount,
  getWerewolfViewModel,
  PRESET_TEMPLATES,
} from '@game-judge/game-engine/games/werewolf/public';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { StepInteraction } from '@/features/room/steps/useStepInteraction';
import { createEngineGame } from '@/games/werewolf/room/__tests__/harness/engineGame';
import type { SheriffElectionViewModel } from '@/games/werewolf/room/day/sheriffElectionViewModel';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { buildWerewolfGuideMessage } from '@/games/werewolf/room/werewolfGuideMessage';
import {
  createWerewolfPlayerActions,
  createWerewolfRoomCapabilities,
  createWerewolfRoomShellModel,
  createWerewolfStepActionList,
  deriveWerewolfSeatCounts,
} from '@/games/werewolf/room/werewolfRoomAdapter';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';
import { expectHostLineFollowsBeginKey } from '@/test-utils/viewingHostLine';

import { WEREWOLF_GUIDANCE_MATRIX } from '../room/werewolfGuidanceMatrix';

const STATUSES: readonly GameStatus[] = [
  GameStatus.Unseated,
  GameStatus.Seated,
  GameStatus.Assigned,
  GameStatus.Ready,
  GameStatus.Ongoing,
  GameStatus.Day,
  GameStatus.Ended,
];

let activeNight: GameState;
beforeAll(() => {
  const preset = PRESET_TEMPLATES.find((candidate) => candidate.name === '预女猎白');
  if (preset === undefined) throw new Error('[FAIL-FAST] Missing guidance-matrix preset');
  activeNight = createEngineGame(
    preset.name,
    new Map(preset.roles.map((role, seat) => [seat, role])),
  ).getGameState();
});

function createGameState(overrides: Partial<GameState> = {}): GameState {
  return { ...activeNight, ...overrides };
}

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

const ELECTION_VIEW: SheriffElectionViewModel = {
  phase: 'registration',
  phaseTitle: '报名上警',
  phaseDescription: '玩家可报名',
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
  canAdvance: false,
  advanceLabel: null,
};

function createElection(): SheriffElectionPanelModel {
  return {
    view: ELECTION_VIEW,
    deadlineAt: null,
    register: vi.fn(async () => undefined),
    cancelRegistration: vi.fn(async () => undefined),
    withdraw: vi.fn(async () => undefined),
    vote: vi.fn(async () => undefined),
    voteKey: () => ({ key: 'sheriff-vote', label: '投票', action: vi.fn(async () => undefined) }),
    advance: vi.fn(async () => undefined),
    endBySelfDestruct: vi.fn(() => Promise.resolve()),
  };
}

// The engine harness seats the host at 0 and `player_<n>` at seat n
// (room/__tests__/harness/engineGame.ts).
const HOST_SEAT = 0;
const SEATED_SEAT = 1;
/** A seat that is neither the host's nor the seated viewer's. */
const OTHER_SEAT = 2;

function bottomFor(
  status: GameStatus,
  audience: RoomViewerAudience,
  roleViewedSeats: readonly number[] = [],
): { message: string | null; hostManagement: RoomHostManagementModel | null } {
  const viewer = viewerFor(audience, {
    hostUserId: activeNight.hostUserId,
    hostSeat: HOST_SEAT,
    seatedUserId: `player_${SEATED_SEAT}`,
    seatedSeat: SEATED_SEAT,
  });
  const state = createGameState({
    status,
    ...(status === GameStatus.Assigned ? { roleViewedSeats: [...roleViewedSeats] } : {}),
  });
  const viewModel = getWerewolfViewModel(state, { seat: viewer.seat, isHost: viewer.isHost });
  const sheriffElectionPanel = status === GameStatus.Day ? createElection() : null;
  // The review exists from Day on; guidance does not depend on its content.
  const review =
    status === GameStatus.Day || status === GameStatus.Ended
      ? { isEnabled: true as const, onPress: vi.fn() }
      : null;
  const capabilities = createWerewolfRoomCapabilities({
    status,
    isHost: viewer.isHost,
    mySeat: viewer.seat,
    hasOccupiedSeats: true,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    openProfile: vi.fn(),
    takeOverBots: { isAllowed: false, reason: null },
    shareRoom: vi.fn(),
  });
  const actionList = createWerewolfStepActionList({
    viewModel,
    step: EMPTY_STEP,
    isHost: viewer.isHost,
    effectiveSeat: viewer.seat,
    isAudioPlaying: false,
    review,
    onViewRole: vi.fn(),
    onPersonalView: vi.fn(),
  });
  const playerActions = createWerewolfPlayerActions({
    state: projectWerewolfStateForUser(state, state.hostUserId),
    viewModel,
    isHost: viewer.isHost,
    isAudioPlaying: false,
    actions: actionList,
    actionMessage: null,
    nightStatusLine: null,
    isStepActor: viewModel.step?.isActor === true,
    guideMessage: buildWerewolfGuideMessage({
      isHost: viewer.isHost,
      roomStatus: status,
      effectiveSeat: viewer.seat,
      viewModel,
      viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
    }),
    sheriffElectionPanel,
    openSheriffDetails: vi.fn(),
    openSheriffVote: vi.fn(),
  });
  const model = createWerewolfRoomShellModel({
    state: projectWerewolfStateForUser(state, state.hostUserId),
    viewModel,
    revision: 1,
    roomCode: '1234',
    viewer,
    capabilities,
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    commands: testKeyGroup(),
    seatConfirmation: null,
    profile: null,
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/room/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    onSeatPress: vi.fn(),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    user: { id: viewer.userId, avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    controlledSeat: null,
    onReleaseBot: vi.fn(),
    onBotSeatLongPress: null,
    playerActions,
    sheriffElectionPanel,
    panelFlow: { lastNightInfoConfirmed: false },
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
    onSelectMvp: vi.fn(),
  });
  expectZoneHierarchy(model, `${model.phase}/${model.step ?? '-'}`);
  return { message: model.playerActions.message, hostManagement: model.hostManagement };
}

describe('WEREWOLF_GUIDANCE_MATRIX', () => {
  it('covers exactly the GameStatus list, each exempt cell with a reason', () => {
    expect(Object.keys(WEREWOLF_GUIDANCE_MATRIX).sort()).toEqual(
      STATUSES.map((status) => status as string).sort(),
    );
    for (const row of Object.values(WEREWOLF_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(STATUSES)('holds every viewer cell in status %s', (status) => {
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = WEREWOLF_GUIDANCE_MATRIX[status][viewer];
      const bottom = bottomFor(status, viewer);
      if (status === GameStatus.Day) {
        expect(bottom.message).toBe('报名进行中');
        continue;
      }
      if (cell.kind === 'message') {
        if (typeof bottom.message !== 'string' || bottom.message === '') {
          throw new Error(
            `${status} x ${viewer}: declared a message cell, got ${JSON.stringify(bottom.message)}`,
          );
        }
      } else if (bottom.message !== null) {
        throw new Error(
          `${status} x ${viewer}: declared exempt (${cell.reason}), got ${JSON.stringify(bottom.message)}`,
        );
      }
    }
  });

  it('gives Ended no guide line for any viewer — the panel flow step bar carries it', () => {
    const state = createGameState({ status: GameStatus.Ended });
    const viewModel = getWerewolfViewModel(state, { seat: HOST_SEAT, isHost: true });
    expect(
      buildWerewolfGuideMessage({
        isHost: true,
        roomStatus: GameStatus.Ended,
        effectiveSeat: HOST_SEAT,
        viewModel,
        viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
      }),
    ).toBeNull();
    expect(
      buildWerewolfGuideMessage({
        isHost: false,
        roomStatus: GameStatus.Ended,
        effectiveSeat: SEATED_SEAT,
        viewModel,
        viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
      }),
    ).toBeNull();
  });
});

describe('assigned host line', () => {
  it('leaves the unviewed host to the view key, then waits on every seat with the begin gate', () => {
    expect(bottomFor(GameStatus.Assigned, 'host').message).toBeNull();
    expect(bottomFor(GameStatus.Assigned, 'host', [HOST_SEAT]).message).toBe('还差 11 人查看');
    expect(bottomFor(GameStatus.Assigned, 'host', [HOST_SEAT, SEATED_SEAT]).message).toBe(
      '还差 10 人查看',
    );
    expect(bottomFor(GameStatus.Ready, 'host').message).toBe('全员已查看');
    expect(bottomFor(GameStatus.Ready, 'seated').message).toBe('等待房主开始');
  });

  function seatlessHostLine(status: GameStatus, roleViewedSeats: readonly number[]): string | null {
    const state = createGameState({ status, roleViewedSeats: [...roleViewedSeats] });
    const viewModel = getWerewolfViewModel(state, { seat: null, isHost: true });
    return buildWerewolfGuideMessage({
      isHost: true,
      roomStatus: status,
      effectiveSeat: null,
      viewModel,
      viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
    });
  }

  it('gives a seatless host no line before the viewing stage', () => {
    expect(seatlessHostLine(GameStatus.Seated, [])).toBeNull();
  });

  it('waits on every seat exactly while the begin key is blocked, naming what it counts', () => {
    const everySeat = Array.from(
      { length: getPlayerCount(activeNight.templateRoles) },
      (_, i) => i,
    );
    const points = [[HOST_SEAT], [HOST_SEAT, SEATED_SEAT], everySeat.slice(0, -1), everySeat].map(
      (viewedSeats) => {
        const { message, hostManagement } = bottomFor(GameStatus.Assigned, 'host', viewedSeats);
        if (hostManagement === null) throw new Error('Missing host management');
        const begin = hostManagement.actions.find(
          (action) => action.key === HOST_ACTION_KEYS.startGame,
        );
        if (begin === undefined) throw new Error('Missing begin action');
        const botMark = hostManagement.actions.find(
          (action) => action.key === HOST_ACTION_KEYS.markBotsViewed,
        );
        return { hostLine: message, begin, botMark };
      },
    );
    // The fixture seats no bots; werewolf's start confirmation names no noun.
    expect(expectHostLineFollowsBeginKey(points, { botMark: 'none' })).toBe('角色');
  });

  it('waits on every seat for a seatless host during the viewing stage', () => {
    expect(seatlessHostLine(GameStatus.Assigned, [])).toBe('等待全员查看角色');
  });

  it('clears the line once the begin gate progress is complete', () => {
    // The engine moves Assigned → Ready in the same reducer once every
    // participant has viewed (domain/reducer/lifecycleReducers.ts), so a live room never
    // shows this cell; it pins the line to the begin gate's progress.
    const everySeat = Array.from(
      { length: getPlayerCount(activeNight.templateRoles) },
      (_, i) => i,
    );
    expect(seatlessHostLine(GameStatus.Assigned, everySeat)).toBeNull();
  });
});

describe('assigned seated line', () => {
  const VIEW_HINT = '请点击「查看身份」';

  it('leaves the tally as the sole line until personal confirmation', () => {
    expect(bottomFor(GameStatus.Assigned, 'seated').message).toBeNull();
    expect(bottomFor(GameStatus.Assigned, 'seated', [HOST_SEAT, OTHER_SEAT]).message).toBeNull();
  });

  it('counts remaining seats after personal confirmation', () => {
    expect(bottomFor(GameStatus.Assigned, 'seated', [SEATED_SEAT]).message).toBe('还差 11 人查看');
    expect(bottomFor(GameStatus.Assigned, 'seated', [HOST_SEAT, SEATED_SEAT]).message).toBe(
      '还差 10 人查看',
    );
  });

  it('keeps the spectator waiting on the players whatever the viewing progress', () => {
    expect(bottomFor(GameStatus.Assigned, 'spectator').message).toBe('等待玩家查看身份');
    expect(bottomFor(GameStatus.Assigned, 'spectator', [SEATED_SEAT]).message).toBe(
      '等待玩家查看身份',
    );
  });

  it('keeps the explicit prompt for a controlled seat and restores the host’s own task on release', () => {
    const controlledSeat = OTHER_SEAT;
    const lineFor = (
      roleViewedSeats: readonly number[],
      takeover: number | null,
      isPlagueMode = false,
    ): string | null => {
      const state = createGameState({
        status: GameStatus.Assigned,
        roleViewedSeats: [...roleViewedSeats],
      });
      const viewModel = getWerewolfViewModel(state, { seat: takeover ?? HOST_SEAT, isHost: true });
      return buildWerewolfGuideMessage({
        isHost: true,
        roomStatus: GameStatus.Assigned,
        effectiveSeat: takeover ?? HOST_SEAT,
        controlledSeat: takeover,
        isPlagueMode,
        viewModel,
        viewingProgress: deriveWerewolfSeatCounts(state, viewModel),
      });
    };
    expect(lineFor([controlledSeat], controlledSeat)).toBe('等待全员查看角色');
    expect(lineFor([HOST_SEAT], controlledSeat)).toBe(VIEW_HINT);
    expect(lineFor([controlledSeat], null)).toBeNull();
    expect(lineFor([controlledSeat], null, true)).toBe(VIEW_HINT);
    expect(lineFor([HOST_SEAT], null)).toBe('还差 11 人查看');
  });
});
