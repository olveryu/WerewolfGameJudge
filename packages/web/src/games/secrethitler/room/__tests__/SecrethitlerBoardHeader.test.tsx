import {
  getSecrethitlerViewModel,
  projectSecrethitlerStateForUser,
  secrethitlerActionId,
  type SecrethitlerCommand,
  secrethitlerEngine,
  type SecrethitlerState,
  type SecrethitlerView,
} from '@game-judge/game-engine/games/secrethitler/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render as renderUi,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';

import { IDLE_KEY_GROUP_FLIGHT, type KeyGroupFlight } from '@/components/keyPress';
import { RoomInformationDialog } from '@/features/room/components/RoomInformationDialog';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import { createFakeBgm } from '@/test-utils/fakeBgm';
import { roomKeyState } from '@/test-utils/keyGroup';
import { liveKeyGroupWrapper } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import {
  buildSecrethitlerPhaseStates,
  buildSecrethitlerTestLobby,
  completeSecrethitlerTestVote,
  secrethitlerTestScreen,
  sendSecrethitlerSeatCommand,
  startSecrethitlerTestGame,
} from '@/test-utils/secrethitlerState';
import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert } from '@/utils/alert';
import * as alertPresets from '@/utils/alertPresets';

import {
  secrethitlerPolicyFascistImage,
  secrethitlerPolicyLiberalImage,
} from '../../assets/secrethitlerPolicyImages';
import {
  secrethitlerVoteFailImage,
  secrethitlerVotePassImage,
} from '../../assets/secrethitlerVoteImages';
import { secrethitlerReview } from '../../review/secrethitlerReview';
import { shouldShowMatchSummary } from '../secrethitlerPresentation';
import {
  createSecrethitlerHostManagement,
  createSecrethitlerSeatDataSource,
} from '../secrethitlerRoomAdapter';
import {
  buildSecrethitlerBoardStatus,
  SecrethitlerBoardInfo,
  SecrethitlerHistoryDialog,
  SecrethitlerInvestigationResult,
  SecrethitlerPublicResult,
  SecrethitlerRoomScreen,
} from '../SecrethitlerRoomScreen';
import { liveGovernmentTracks } from '../secrethitlerRoomTracks';

/** The room's key group as `RoomShell` provides it; a test moves it into flight and rerenders. */
const roomFlight: KeyGroupFlight = IDLE_KEY_GROUP_FLIGHT;
const RoomKeys = liveKeyGroupWrapper(() => roomFlight, '房间');
const render = (ui: ReactElement) => renderUi(ui, { wrapper: RoomKeys });
const hostView = (state: SecrethitlerState) => projectSecrethitlerStateForUser(state, 'host');

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'host', avatarUrl: null, equippedEffect: null },
    loading: false,
  }),
}));
vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));
vi.mock('@/features/room/services/recentRooms', () => ({ addRecentRoom: vi.fn() }));

const source = seatSource(Array.from({ length: 8 }, (_, index) => seatViewModel(index)));

it('shows a single public preselection only after the opening narration', () => {
  const state = buildSecrethitlerPhaseStates().get('election');
  if (state?.phase.kind !== 'election') throw new Error('Missing election fixture');
  const projected = projectSecrethitlerStateForUser(state, 'spectator');
  const view = projected.model;
  const phase = { ...state.phase, preselectedChancellorSeat: (state.phase.presidentSeat + 1) % 8 };
  expect(() =>
    liveGovernmentTracks(
      {
        ...projected,
        phase: { ...phase, preselectedChancellorSeat: phase.presidentSeat },
        isAudioPlaying: false,
      },
      view,
      source,
    ),
  ).toThrow('Invalid public chancellor candidate');
  expect(
    liveGovernmentTracks({ ...projected, phase, isAudioPlaying: true }, view, source).some(
      (track) => track.layout === 'lineup',
    ),
  ).toBe(false);
  expect(
    liveGovernmentTracks({ ...projected, phase, isAudioPlaying: false }, view, source)[0],
  ).toMatchObject({
    layout: 'lineup',
    positions: [{ label: String(phase.preselectedChancellorSeat + 1) }],
  });
});

it('shows voting progress and keeps policy rules interactive until the result is revealed', () => {
  const fixture = buildSecrethitlerPhaseStates().get('voting');
  if (fixture === undefined || fixture.phase.kind !== 'voting')
    throw new Error('Missing voting fixture');
  const state = {
    ...fixture,
    phase: { ...fixture.phase, votes: { 0: 'ja', 1: 'nein' } },
  } satisfies SecrethitlerState;
  const voting = projectSecrethitlerStateForUser(state, 'spectator');
  expect(liveGovernmentTracks(voting, voting.model, source)[0]).toMatchObject({
    layout: 'lineup',
    heading: `${fixture.phase.presidentSeat + 1} 号总统 · 提名总理`,
    positions: [{ label: String(fixture.phase.chancellorSeat + 1) }],
  });
  const { rerender } = render(
    <BoardStatusPreview
      status={buildSecrethitlerBoardStatus({
        state: voting,
        view: voting.model,
        source,
        actionMessage: null,
      })}
    />,
  );
  expect(screen.getByText('政府投票中')).toBeInTheDocument();
  expect(document.body).toHaveTextContent('已投 2 / 8 票');
  for (const seat of [3, 4, 5, 6, 7, 8]) expect(screen.getByLabelText(`${seat}号`)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /自由派政策第1张.*查看规则/ }));
  expect(screen.getByRole('dialog', { name: '自由派政策 1' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭自由派政策 1' }));

  const complete = {
    ...state,
    phase: {
      ...state.phase,
      votes: { 0: 'ja', 1: 'nein', 2: 'ja', 3: 'ja', 4: 'ja', 5: 'ja', 6: 'ja', 7: 'ja' },
      deadlineAt: Date.now() + 5000,
    },
  } satisfies SecrethitlerState;
  const counted = projectSecrethitlerStateForUser(complete, 'spectator');
  rerender(
    <BoardStatusPreview
      status={buildSecrethitlerBoardStatus({
        state: counted,
        view: counted.model,
        source,
        actionMessage: null,
      })}
    />,
  );
  expect(screen.getByRole('timer')).toHaveTextContent('5 秒后揭晓');
  expect(document.body).not.toHaveTextContent('已投 8 / 8 票');
  expect(screen.queryByText(/未投票：/)).not.toBeInTheDocument();
});

it('shows public vote results without allowing dismissal or confirmation', () => {
  const state = buildSecrethitlerPhaseStates().get('publicResult');
  if (
    state === undefined ||
    state.phase.kind !== 'publicResult' ||
    state.phase.previous.kind !== 'voting'
  )
    throw new Error('Missing vote result fixture');
  const submit = vi.fn(async () => false);
  const props = {
    ...secrethitlerTestScreen(state, 0),
    effectiveSeat: 0,
    controlledSeat: null,
    isHost: false,
    submit,
  };
  const { rerender } = render(<SecrethitlerPublicResult screen={props} />);
  expect(screen.getByRole('dialog', { name: '公共结果' })).toBeVisible();
  expect(screen.getByText(/政府通过/)).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerSettledVoteBanner)).toHaveAttribute(
    'src',
    secrethitlerVotePassImage,
  );
  expect(screen.getByRole('list', { name: '' })).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerVoteResultRow(0))).toHaveTextContent(/^1号 赞成$/);
  const voteResult = props.viewModel.publicVoteResult;
  if (voteResult === null) throw new Error('Missing public vote result');
  rerender(
    <SecrethitlerPublicResult
      screen={{
        ...props,
        viewModel: {
          ...props.viewModel,
          publicVoteResult: { ...voteResult, passed: false },
        },
      }}
    />,
  );
  expect(screen.getByText(/政府未通过/)).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerSettledVoteBanner)).toHaveAttribute(
    'src',
    secrethitlerVoteFailImage,
  );
  const legislative = buildSecrethitlerPhaseStates().get('legislativeChancellor');
  if (legislative === undefined || legislative.phase.kind !== 'legislativeChancellor')
    throw new Error('Missing legislative fixture');
  rerender(
    <SecrethitlerPublicResult
      screen={{
        ...props,
        state: hostView({
          ...state,
          phase: { ...state.phase, previous: legislative.phase, policy: 'liberal' },
        }),
        viewModel: { ...props.viewModel, publicVoteResult: null },
      }}
    />,
  );
  expect(screen.getByText('施行自由派政策')).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerPolicyResultImage)).toHaveAttribute(
    'src',
    secrethitlerPolicyLiberalImage,
  );
  rerender(
    <SecrethitlerPublicResult
      screen={{
        ...props,
        state: hostView({
          ...state,
          phase: { ...state.phase, previous: legislative.phase, policy: 'fascist' },
        }),
        viewModel: { ...props.viewModel, publicVoteResult: null },
      }}
    />,
  );
  expect(screen.getByText('施行法西斯政策')).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerPolicyResultImage)).toHaveAttribute(
    'src',
    secrethitlerPolicyFascistImage,
  );
  expect(screen.queryByTestId(TESTIDS.secrethitlerSettledVoteBanner)).not.toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: '公共结果' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '知道了' })).not.toBeInTheDocument();
  expect(submit).not.toHaveBeenCalled();
});

it('shows the enacted policy image for chaos without revealing secret ballots', () => {
  const state = buildSecrethitlerPhaseStates().get('publicResult');
  if (state === undefined || state.phase.kind !== 'publicResult')
    throw new Error('Missing public result fixture');
  const secretState = {
    ...state,
    config: { ...state.config, voteMode: 'secret' },
    phase: { ...state.phase, chaosPolicy: 'fascist' },
  } satisfies SecrethitlerState;
  render(
    <SecrethitlerPublicResult
      screen={{
        ...secrethitlerTestScreen(secretState, 0),
        effectiveSeat: 0,
        controlledSeat: null,
        isHost: false,
        submit: vi.fn(async () => true),
      }}
    />,
  );
  expect(screen.getByText('混乱：自动施行法西斯政策')).toBeVisible();
  expect(screen.getByTestId(TESTIDS.secrethitlerPolicyResultImage)).toHaveAttribute(
    'src',
    secrethitlerPolicyFascistImage,
  );
  expect(screen.queryByRole('heading', { name: '投票明细' })).not.toBeInTheDocument();
});

it('projects aggregate vote results while hiding secret ballots', () => {
  const state = buildSecrethitlerPhaseStates().get('publicResult');
  if (
    state === undefined ||
    state.phase.kind !== 'publicResult' ||
    state.phase.previous.kind !== 'voting'
  )
    throw new Error('Missing vote result fixture');
  const publicView = projectSecrethitlerStateForUser(
    { ...state, config: { ...state.config, voteMode: 'public' } } satisfies SecrethitlerState,
    'spectator',
  ).model;
  const publicVoteResult = publicView.publicVoteResult;
  if (publicVoteResult === null) throw new Error('Missing public vote result projection');
  expect(publicVoteResult.votes).toHaveLength(state.livingSeats.length);
  expect(publicVoteResult.passed).toBe(true);

  const secretView = projectSecrethitlerStateForUser(
    { ...state, config: { ...state.config, voteMode: 'secret' } } satisfies SecrethitlerState,
    'spectator',
  ).model;
  expect(secretView.publicVoteResult).toEqual({
    yesCount: publicVoteResult.yesCount,
    noCount: publicVoteResult.noCount,
    passed: publicVoteResult.passed,
    votes: null,
  });
});

it('lets the overdue Secret Hitler host retry public-result settlement', () => {
  const state = buildSecrethitlerPhaseStates().get('publicResult');
  if (state === undefined || state.phase.kind !== 'publicResult')
    throw new Error('Missing public result fixture');
  vi.useFakeTimers();
  vi.setSystemTime(new Date(state.phase.deadlineAt + 5_000));
  const submit = vi.fn(async () => false);
  const props = {
    ...secrethitlerTestScreen(state, 0),
    effectiveSeat: 0,
    controlledSeat: null,
    isHost: true,
    submit,
  };
  const rendered = render(<SecrethitlerPublicResult screen={props} />);
  try {
    fireEvent.click(screen.getByTestId(TESTIDS.stageSettleRescueRetryButton));
    expect(submit).toHaveBeenCalledWith(
      '重新推进',
      {
        type: 'secrethitler.phase.retrySettle',
      },
      { actionKey: 'secrethitler-retry-settle' },
    );
  } finally {
    rendered.unmount();
    vi.useRealTimers();
  }
});

it('shows a pending private investigation only to its president until explicit acknowledgement', async () => {
  const state = buildSecrethitlerPhaseStates().get('investigationResult');
  if (state === undefined || state.phase.kind !== 'investigationResult')
    throw new Error('Missing investigation result fixture');
  const submit = vi.fn(async () => false);
  const seat = state.phase.presidentSeat;
  const props = {
    ...secrethitlerTestScreen(state, seat),
    controlledSeat: seat,
    submit,
  };
  const seats = createSecrethitlerSeatDataSource({
    state: hostView(state),
    revision: 1,
    userId: 'host',
    controlledSeat: null,
  });
  const { rerender } = render(<SecrethitlerInvestigationResult screen={props} seats={seats} />);
  expect(screen.getByRole('dialog', { name: '私密调查结果' })).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(submit).toHaveBeenCalledWith(
    '确认调查结果',
    { actionId: secrethitlerActionId(state), type: 'secrethitler.action.acknowledgeInvestigation' },
    { actionKey: 'secrethitler-acknowledge-investigation', controlledSeat: seat },
  );
  expect(screen.getByRole('dialog', { name: '私密调查结果' })).toBeVisible();
  rerender(
    <SecrethitlerInvestigationResult
      seats={seats}
      screen={{ ...props, ...secrethitlerTestScreen(state, null) }}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: '私密调查结果' })).not.toBeInTheDocument(),
  );
});

it('allows assigning roles when every occupied seat is a bot', () => {
  const initial = secrethitlerEngine.createInitialState(
    { numberOfPlayers: 5, voteMode: 'public' },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const decision = secrethitlerEngine.decide(
    initial,
    { type: 'room.seat.fillBots' },
    {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat: null,
      nowMs: 1000,
      commandId: 'fill',
      randomSeed: 'all-bots',
    },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  const state = decision.events.reduce(secrethitlerEngine.evolve, initial);
  const denied = { isAllowed: false, reason: null } as const;
  const panel = createSecrethitlerHostManagement({
    state: hostView(state),
    submit: vi.fn(async () => true),
    onMusicSettings: vi.fn(),
    capabilities: {
      canConfigureGame: denied,
      canFillBots: denied,
      canClearSeats: denied,
      canShareRoom: denied,
    },
  });
  const assignAction = panel.actions.find((action) => action.label === '分配角色');
  expect(roomKeyState(assignAction)?.kind).toBe('ready');
});

it.each(['lobby', 'viewing'] as const)('hides the match summary during %s', (phase) => {
  const state = buildSecrethitlerPhaseStates().get(phase);
  if (state === undefined) throw new Error(`Missing ${phase} fixture`);
  expect(shouldShowMatchSummary(hostView(state))).toBe(false);
});

it('keeps the match summary hidden until first-night narration finishes', () => {
  const states = buildSecrethitlerPhaseStates();
  const night = states.get('night');
  const election = states.get('election');
  if (night === undefined || election === undefined)
    throw new Error('Missing first-night transition fixtures');
  expect(shouldShowMatchSummary(hostView(night))).toBe(false);
  startSecrethitlerTestGame(buildSecrethitlerTestLobby(), (state) => {
    if (state.phase.kind !== 'election' || !state.isAudioPlaying) return;
    expect(shouldShowMatchSummary(hostView(state))).toBe(false);
  });
  expect(shouldShowMatchSummary(hostView(election))).toBe(true);
});

it('explains policy effects without dismissing the room tracks', async () => {
  const state = buildSecrethitlerPhaseStates().get('election');
  if (state === undefined) throw new Error('Missing election fixture');
  const election = hostView(state);
  render(
    <BoardStatusPreview
      status={buildSecrethitlerBoardStatus({
        state: election,
        view: election.model,
        source,
        actionMessage: null,
      })}
    />,
  );
  await userEvent.click(screen.getByRole('button', { name: /法西斯政策第3张/ }));
  const policy = screen.getByRole('dialog', { name: '法西斯政策 3' });
  expect(policy).toHaveTextContent('临时总统提名总理');
  expect(policy).toHaveTextContent('希特勒一旦当选总理');
  expect(policy).toHaveTextContent('混乱自动施行政策时不触发总统权力');
  await userEvent.click(screen.getByRole('button', { name: '关闭法西斯政策 3' }));
  expect(screen.getByRole('list', { name: '选举失败轨道' })).toBeVisible();
});

it('uses electronic first-night guidance without manual progression controls', () => {
  const state = buildSecrethitlerPhaseStates().get('night');
  if (state === undefined) throw new Error('Missing night fixture');
  const denied = { isAllowed: false, reason: null } as const;
  const panel = createSecrethitlerHostManagement({
    state: hostView(state),
    submit: vi.fn(async () => true),
    onMusicSettings: vi.fn(),
    capabilities: {
      canConfigureGame: denied,
      canFillBots: denied,
      canClearSeats: denied,
      canShareRoom: denied,
    },
  });
  expect(panel.task).toBeNull();
  const actions = panel.actions;
  expect(actions.map((action) => action.label)).toEqual(['标记机器人已确认', '重新开始']);
});

it('keeps terminal details behind the shared record dialog and preserves results and labels', async () => {
  const user = userEvent.setup();
  const state = buildSecrethitlerPhaseStates().get('ended');
  if (state === undefined || state.phase.kind !== 'ended') throw new Error('Missing ended fixture');
  const view = hostView(state).model;
  if (view === null) throw new Error('Missing ended view');
  const { rerender } = render(
    <BoardStatusPreview
      status={buildSecrethitlerBoardStatus({
        state: hostView(state),
        source,
        view: view,
        actionMessage: null,
      })}
    />,
  );
  expect(screen.getByText(/获胜/)).toBeInTheDocument();
  expect(screen.queryByText('1 号 · 房主（你）')).not.toBeInTheDocument();
  const onClose = vi.fn();
  rerender(
    <SecrethitlerHistoryDialog
      open
      onExitComplete={() => undefined}
      state={hostView(state)}
      view={view}
      mySeat={0}
      onClose={onClose}
    />,
  );
  expect(screen.getByRole('dialog', { name: '对局记录' })).toBeInTheDocument();
  expect(screen.getByText('1 号 · 房主（你）')).toBeInTheDocument();
  expect(screen.getAllByText(/（机器人）/)).toHaveLength(6);
  expect(screen.getByText(/至少 5 名真人.*注册玩家获得 33 经验/)).toBeInTheDocument();
  expect(screen.getByRole('list', { name: '自由派政策轨道' })).toBeVisible();
  expect(screen.getByRole('list', { name: '法西斯政策轨道' })).toBeVisible();
  expect(screen.getByText('公开对局记录')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /自由派政策第1张.*查看规则/ }));
  const policyDialog = screen.getByRole('dialog', { name: '自由派政策 1' });
  await user.click(within(policyDialog).getByRole('button', { name: '关闭自由派政策 1' }));
  expect(screen.getByRole('dialog', { name: '对局记录' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: '关闭详情' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it('stands the match record in the lookup bar once the first government settled', async () => {
  const states = buildSecrethitlerPhaseStates();
  const viewing = states.get('viewing');
  const election = states.get('election');
  const settled = states.get('executive');
  if (viewing === undefined || election === undefined || settled === undefined)
    throw new Error('Missing phase fixture');
  const identity = testIdentity('secrethitler');
  const session = createFakeRoomLink<SecrethitlerView, SecrethitlerCommand>(
    readyLinkSnapshot(identity, createRoomSnapshot(hostView(viewing), 1)),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: 390,
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SecrethitlerRoomScreen
          room={identity.room}
          entryReason={null}
          onOpenMusicSettings={vi.fn()}
          onOpenRoomSettings={vi.fn()}
          onOpenUserSettings={vi.fn()}
          session={session}
          review={secrethitlerReview}
          audio={{
            ...createFakeBgm(),
            preload: vi.fn(),
            playEffect: vi.fn(async () => undefined),
            stopNarration: vi.fn(),
            setBgmVolume: vi.fn(),
            setGameAudioVolume: vi.fn(),
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.queryByTestId(TESTIDS.secrethitlerHistoryButton)).not.toBeInTheDocument();
  act(() => session.publishRoom(createRoomSnapshot(hostView(election), 2)));
  // The first election has no settled government yet, so there is no public record.
  expect(screen.queryByTestId(TESTIDS.secrethitlerHistoryButton)).not.toBeInTheDocument();
  act(() => session.publishRoom(createRoomSnapshot(hostView(settled), 3)));
  const zone = within(screen.getByTestId(TESTIDS.roomActionZoneLookups));
  fireEvent.click(zone.getByTestId(TESTIDS.secrethitlerHistoryButton));
  expect(screen.getByRole('dialog', { name: '对局记录' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: '对局记录' })).not.toBeInTheDocument(),
  );
});

it('automatically opens the acting president hand when reconnecting', () => {
  const state = buildSecrethitlerPhaseStates().get('legislativePresident');
  if (state === undefined || state.phase.kind !== 'legislativePresident')
    throw new Error('Missing president hand fixture');
  const presidentState: SecrethitlerState = {
    ...state,
    phase: { ...state.phase, presidentSeat: 0 },
  };
  const identity = testIdentity('secrethitler');
  const session = createFakeRoomLink<SecrethitlerView, SecrethitlerCommand>(
    readyLinkSnapshot(identity, createRoomSnapshot(hostView(presidentState), 1)),
  );
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SecrethitlerRoomScreen
          room={identity.room}
          entryReason={null}
          onOpenMusicSettings={vi.fn()}
          onOpenRoomSettings={vi.fn()}
          onOpenUserSettings={vi.fn()}
          session={session}
          review={secrethitlerReview}
          audio={{
            ...createFakeBgm(),
            preload: vi.fn(),
            playEffect: vi.fn(async () => undefined),
            stopNarration: vi.fn(),
            setBgmVolume: vi.fn(),
            setGameAudioVolume: vi.fn(),
          }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole('dialog', { name: '查看并弃牌' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '关闭' })).not.toBeInTheDocument();
});

it.each([
  ['investigate', '调查', 'secrethitler.action.investigate', '调查2号？', ''],
  ['specialElection', '特别选举', 'secrethitler.action.specialElection', '指定2号为下任总统？', ''],
  ['execute', '处决', 'secrethitler.action.execute', '处决2号？', '处决不可撤销。'],
] as const)(
  'picks the %s target on the seat board before confirming',
  async (power, action, type, title, body) => {
    const states = buildSecrethitlerPhaseStates();
    const base = states.get('executive');
    if (base === undefined) throw new Error('Missing president fixture');
    const state: SecrethitlerState = {
      ...base,
      isAudioPlaying: false,
      lastChancellorSeat: null,
      lastPresidentSeat: null,
      investigatedSeats: [],
      phase: { kind: 'executive', presidentSeat: 0, returnToSeat: null, power, preview: [] },
    };
    const error = vi.spyOn(alertPresets, 'showErrorToast').mockImplementation(() => undefined);
    const notice = vi.spyOn(alertPresets, 'showNoticeToast').mockImplementation(() => undefined);
    const identity = testIdentity('secrethitler');
    const session = createFakeRoomLink<SecrethitlerView, SecrethitlerCommand>(
      readyLinkSnapshot(identity, createRoomSnapshot(hostView(state), 1)),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SecrethitlerRoomScreen
            room={identity.room}
            entryReason={null}
            onOpenMusicSettings={vi.fn()}
            onOpenRoomSettings={vi.fn()}
            onOpenUserSettings={vi.fn()}
            session={session}
            review={secrethitlerReview}
            audio={{
              ...createFakeBgm(),
              preload: vi.fn(),
              playEffect: vi.fn(async () => undefined),
              stopNarration: vi.fn(),
              setBgmVolume: vi.fn(),
              setGameAudioVolume: vi.fn(),
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // The power must be used, so the seats are live without pressing a key first.
    expect(screen.queryByRole('button', { name: action })).not.toBeInTheDocument();
    const zone = screen.getByTestId(TESTIDS.roomActionZone);
    fireEvent.click(screen.getByTestId(TESTIDS.seatTilePressable(0)));
    expect(zone).toHaveAttribute('data-zone-state', 'choices');
    fireEvent.click(screen.getByTestId(TESTIDS.seatTilePressable(1)));
    expect(zone).toHaveAttribute('data-zone-state', 'confirm');
    expect(within(zone).getByRole('heading', { name: title })).toBeVisible();
    if (body !== '') expect(zone).toHaveTextContent(body);
    expect(session.dispatch).not.toHaveBeenCalled();
    session.dispatch.mockResolvedValueOnce({
      kind: 'undelivered',
      commandId: 'target',
      cause: 'network',
    });
    const confirm = within(zone).getByTestId(TESTIDS.roomActionZoneConfirm);
    await waitFor(() => expect(confirm).toHaveAttribute('data-armed', 'true'));
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(session.dispatch).toHaveBeenCalledWith(
        { type, actionId: secrethitlerActionId(state), targetSeatId: 1 },
        expect.anything(),
      ),
    );
    // The failed delivery is reported and the question stays for a retry with the same target.
    await waitFor(() => expect(error).toHaveBeenCalled());
    await waitFor(() => expect(confirm).not.toHaveAttribute('aria-busy', 'true'));
    expect(zone).toHaveAttribute('data-zone-state', 'confirm');
    session.dispatch.mockResolvedValueOnce({
      kind: 'undelivered',
      commandId: 'target-retry',
      cause: 'network',
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(session.dispatch).toHaveBeenCalledTimes(2));
    expect(session.dispatch).toHaveBeenLastCalledWith(
      { type, actionId: secrethitlerActionId(state), targetSeatId: 1 },
      expect.anything(),
    );
    await waitFor(() => expect(error).toHaveBeenCalledTimes(2));
    expect(notice).not.toHaveBeenCalled();
    error.mockRestore();
    notice.mockRestore();
    const remaining = alertStore.getSnapshot();
    if (remaining !== null) dismissAlert(remaining.generation);
  },
);

/** Mounts the host's room inside the night, as after a reload, over recording audio. */
function renderHostNight(state: SecrethitlerState) {
  const identity = testIdentity('secrethitler');
  const session = createFakeRoomLink<SecrethitlerView, SecrethitlerCommand>(
    readyLinkSnapshot(identity, createRoomSnapshot(hostView(state), 1)),
  );
  const audio = {
    ...createFakeBgm(),
    preload: vi.fn(),
    playEffect: vi.fn(async () => undefined),
    stopNarration: vi.fn(),
    setBgmVolume: vi.fn(),
    setGameAudioVolume: vi.fn(),
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SecrethitlerRoomScreen
          room={identity.room}
          entryReason={null}
          onOpenMusicSettings={vi.fn()}
          onOpenRoomSettings={vi.fn()}
          onOpenUserSettings={vi.fn()}
          session={session}
          review={secrethitlerReview}
          audio={audio}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { audio, session };
}

function rejectGovernment(state: SecrethitlerState) {
  if (state.phase.kind !== 'election') throw new Error('Expected election');
  const president = state.phase.presidentSeat;
  const [chancellorSeatId] = getSecrethitlerViewModel(state, president).eligibleChancellorSeats;
  if (chancellorSeatId === undefined) throw new Error('Expected candidate');
  for (const type of [
    'secrethitler.government.preselect',
    'secrethitler.government.nominate',
  ] as const)
    state = sendSecrethitlerSeatCommand(state, president, {
      type,
      actionId: secrethitlerActionId(state),
      chancellorSeatId,
    });
  for (const seat of state.livingSeats)
    state = sendSecrethitlerSeatCommand(state, seat, {
      type: 'secrethitler.government.castVote',
      vote: 'nein',
      actionId: secrethitlerActionId(state),
    });
  return completeSecrethitlerTestVote(state);
}

it.each([
  { mode: 'human', controlledSeat: null },
  { mode: 'takeover', controlledSeat: 2 },
])(
  'does not upgrade a stale $mode preselection sheet into a final nomination',
  async ({ controlledSeat }) => {
    const initial = startSecrethitlerTestGame(buildSecrethitlerTestLobby());
    const state = controlledSeat === null ? initial : rejectGovernment(rejectGovernment(initial));
    if (state.phase.kind !== 'election') throw new Error('Expected election');
    const president = state.phase.presidentSeat;
    expect(president).toBe(controlledSeat ?? 0);
    const [first, second] = getSecrethitlerViewModel(state, president).eligibleChancellorSeats;
    if (first === undefined || second === undefined) throw new Error('Expected candidates');
    const { session } = renderHostNight(state);
    session.dispatch.mockResolvedValue(successfulRoomCommand(hostView(state)));
    if (controlledSeat !== null) {
      fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
      fireEvent.click(await screen.findByTestId(TESTIDS.roomBotEntry));
      fireEvent.click(screen.getByTestId(TESTIDS.roomBotSelect(controlledSeat)));
    }
    fireEvent.click(screen.getByTestId(TESTIDS.secrethitlerGameAction));
    const row = (seat: number) => screen.getByTestId(TESTIDS.secrethitlerNominationRow(seat));
    fireEvent.click(row(second));
    const renamed = sendSecrethitlerSeatCommand(state, 0, {
      type: 'room.profile.update',
      profile: { displayName: 'Renamed' },
    });
    act(() => session.publishRoom(createRoomSnapshot(hostView(renamed), 2)));
    expect(row(second)).toHaveAttribute('aria-checked', 'true');
    const old = screen.getByTestId(TESTIDS.secrethitlerNominationConfirm);
    const locked = sendSecrethitlerSeatCommand(renamed, president, {
      type: 'secrethitler.government.preselect',
      actionId: secrethitlerActionId(state),
      chancellorSeatId: first,
    });
    act(() => session.publishRoom(createRoomSnapshot(hostView(locked), 3)));
    fireEvent.click(old);
    expect(session.dispatch).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByTestId(TESTIDS.secrethitlerNominationModal)).toBeNull(),
    );
    fireEvent.click(screen.getByTestId(TESTIDS.secrethitlerGameAction));
    expect(row(first)).toHaveAttribute('aria-checked', 'true');
    expect(row(second)).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(row(first));
    fireEvent.click(row(second));
    fireEvent.click(screen.getByTestId(TESTIDS.secrethitlerNominationConfirm));
    await waitFor(() =>
      expect(session.dispatch).toHaveBeenCalledWith(
        {
          type: 'secrethitler.government.nominate',
          actionId: secrethitlerActionId(locked),
          chancellorSeatId: second,
        },
        expect.objectContaining({ controlledSeat }),
      ),
    );
  },
);

it('asks the re-entering host to continue the night before music starts', async () => {
  const night = buildSecrethitlerPhaseStates().get('night');
  if (night === undefined) throw new Error('Missing night fixture');
  const { audio, session } = renderHostNight({ ...night, isAudioPlaying: false });

  expect(screen.getByRole('alertdialog', { name: '已返回房间' })).toBeVisible();
  expect(audio.isBgmPlaying()).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: '继续游戏' }));

  await waitFor(() => expect(audio.isBgmPlaying()).toBe(true));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog', { name: '已返回房间' })).not.toBeInTheDocument();
  });
  expect(session.dispatch).not.toHaveBeenCalled();
});

it('shows private night recognition through the shared view action', async () => {
  const night = buildSecrethitlerPhaseStates().get('night');
  if (night === undefined) throw new Error('Missing night fixture');
  const fascistSeat = Object.entries(night.identities).find(([, role]) => role === 'fascist')?.[0];
  if (fascistSeat === undefined) throw new Error('Missing fascist');
  const originalRole = night.identities[0];
  if (originalRole === undefined) throw new Error('Missing host identity');
  const state: SecrethitlerState = {
    ...night,
    isAudioPlaying: false,
    identities: { ...night.identities, 0: 'fascist', [fascistSeat]: originalRole },
  };
  renderHostNight(state);
  // A host entering the night first resumes it from the shared dialog.
  fireEvent.click(screen.getByRole('button', { name: '继续游戏' }));
  await waitFor(() => {
    expect(screen.queryByRole('alertdialog', { name: '已返回房间' })).not.toBeInTheDocument();
  });
  fireEvent.click(screen.getByRole('button', { name: '查看夜间信息' }));
  const zone = screen.getByTestId(TESTIDS.roomActionZone);
  expect(within(zone).getByRole('heading', { name: '查看夜间信息？' })).toBeVisible();
  const view = within(zone).getByTestId(TESTIDS.roomActionZoneConfirm);
  await waitFor(() => expect(view).toHaveAttribute('data-armed', 'true'));
  fireEvent.click(view);
  expect(zone).toHaveAttribute('data-zone-state', 'notice');
  expect(zone).toHaveTextContent('坏人互认');
  expect(zone).toHaveTextContent('仅你获准查看');
  const people = within(zone).getAllByRole('listitem');
  for (const person of people) {
    expect(within(person).getByRole('img', { name: /号$/ })).toBeVisible();
    expect(person).toHaveTextContent(/希特勒|法西斯/);
  }
});

it('shows public composition in the room dialog without revealing seat identities', async () => {
  const user = userEvent.setup();
  const state = buildSecrethitlerPhaseStates().get('viewing');
  if (state === undefined) throw new Error('Missing viewing fixture');
  render(
    <RoomInformationDialog
      information="configuration"
      gameTitle="秘密希特勒"
      playerCount={state.config.numberOfPlayers}
      guide={null}
      configuration={<SecrethitlerBoardInfo state={hostView(state)} embedded />}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText('秘密希特勒（8人）')).toBeVisible();
  expect(screen.queryByRole('button', { name: '展开配置' })).not.toBeInTheDocument();
  expect(screen.getByText('投票方式').nextElementSibling).toHaveTextContent('公投');
  expect(screen.getByText('自由派×5')).toBeInTheDocument();
  expect(screen.getByText('法西斯×2')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /^希特勒/ }));
  expect(screen.getByRole('dialog', { name: '希特勒' })).toBeInTheDocument();
  expect(screen.getByText('胜利条件')).toBeInTheDocument();
  expect(screen.queryByText(/号 ·/)).not.toBeInTheDocument();
});

it('shows the configured Secret Hitler ballot mode in the room configuration', () => {
  const state = buildSecrethitlerPhaseStates().get('viewing');
  if (state === undefined) throw new Error('Missing viewing fixture');
  render(
    <SecrethitlerBoardInfo
      state={hostView({ ...state, config: { ...state.config, voteMode: 'secret' } })}
      embedded
    />,
  );

  expect(screen.getByText('投票方式').nextElementSibling).toHaveTextContent('暗投');
});
