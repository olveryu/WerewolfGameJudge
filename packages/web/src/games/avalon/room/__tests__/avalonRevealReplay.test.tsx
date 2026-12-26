/**
 * 返回房间不重弹结算揭晓（回归钉）：房间屏以含既存结算的中局快照挂载时，
 * 投票 / 任务 / 湖仙三面板都不得出现——那些结算在进房前就已存在，只作
 * 水位基线。只有挂载之后新发生的结算才弹一次；关闭后同一快照重渲染不
 * 再弹。未确认的湖仙结果在重连后仍须展示。
 *
 * 状态一律经真实引擎命令驱动（createInitialState + 公开命令），快照经
 * 可变 fake session 推送，与生产订阅路径同形。
 */
import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  type AvalonCommand,
  avalonEngine,
  type AvalonPlayerCount,
  type AvalonPublicCommand,
  type AvalonState,
  type AvalonView,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  isBotSeat,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, fireEvent, render, type RenderResult, within } from '@testing-library/react';

import { ZONE_CONFIRM_ARM_DELAY_MS } from '@/features/room/components/RoomActionZone';
import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import * as events from '@/platform/diagnostics/roomEvents';
import { avalonViewNightCommand } from '@/test-utils/avalonState';
import { createFakeRoomLink, readyLinkSnapshot } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';
import { TESTIDS } from '@/testids';
import { alertStore } from '@/utils/alert';

import type { AvalonRoomSession } from '../../model/AvalonRoomSession';
import {
  avalonRoomScreenElement,
  AvalonRoomTestProviders,
} from './harness/avalonRoomScreenHarness';

let mockAuthUserId = 'host';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: mockAuthUserId, avatarUrl: null, equippedEffect: null },
    loading: false,
  }),
}));

vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));

// The deadline hook only ticks while the app is foregrounded (same
// mock as the useStageDeadline suite).
vi.mock('@/features/product/hooks/useAppVisibility', () => ({
  useAppVisibility: () => true,
}));

// Recent-room bookkeeping is a storage side effect outside this suite's scope.
vi.mock('@/features/room/services/recentRooms', () => ({
  addRecentRoom: vi.fn(),
}));

const DRIVE_NOW = 1_800_000_000_000;
const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

interface DrivenGame {
  readonly state: AvalonState;
  readonly viewingState: AvalonState;
  actAs: (seat: number, command: AvalonPublicCommand) => void;
  send: (command: AvalonPublicCommand, userId?: string) => void;
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  settle: () => void;
}

/** Real engine drive to the nominate phase: humans take seats, the rest are bots. */
function drivenGame(numberOfPlayers: AvalonPlayerCount, botSeats: readonly number[]): DrivenGame {
  let commandNumber = 0;
  let nowMs = DRIVE_NOW;
  let state = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers },
    { roomCode: '1234', hostUserId: 'host', nowMs: DRIVE_NOW, commandId: 'create' },
  );
  const apply = (command: AvalonPublicCommand, userId: string, controlledSeat: number | null) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const applySystem = (command: AvalonCommand) => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const send = (command: AvalonPublicCommand, userId = 'host') => apply(command, userId, null);
  const settle = () => {
    const phase = state.phase;
    if (
      (phase.kind !== 'vote' &&
        phase.kind !== 'quest' &&
        phase.kind !== 'voteResult' &&
        phase.kind !== 'questResult') ||
      phase.deadlineAt === null
    ) {
      throw new Error('expected an armed vote or quest countdown');
    }
    nowMs = phase.deadlineAt;
    applySystem({ type: 'avalon.phase.settleExpired' });
  };
  /** Acts for one seat: bot seats are driven through the host takeover channel. */
  const actAs = (seat: number, command: AvalonPublicCommand) => {
    if (isBotSeat(state.roster, seat)) apply(command, 'host', seat);
    else apply(command, seatUser(seat), null);
  };
  const humanSeats: number[] = [];
  for (let seat = 0; seat < numberOfPlayers; seat += 1) {
    if (!botSeats.includes(seat)) humanSeats.push(seat);
  }
  for (const seat of humanSeats) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  if (botSeats.length > 0) send({ type: 'room.seat.fillBots' });
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  const viewingState = state;
  for (const seat of humanSeats)
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(seat));
  if (botSeats.length > 0) send({ type: 'avalon.bots.markAllBotsViewed', gameSequence: 1 });
  send({ type: 'avalon.game.begin', gameSequence: 1 });
  const ackAudio = () => {
    if (state.isAudioPlaying) send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
  };
  ackAudio();
  while (state.phase.kind === 'night') {
    for (const seat of getAvalonNightParticipants(state.roles, state.phase.steps.current!.stepId)) {
      actAs(seat, avalonViewNightCommand(state));
    }
    ackAudio();
  }
  return {
    get state() {
      return state;
    },
    viewingState,
    actAs,
    send,
    settle,
  };
}

/** Current leader proposes the first requiredSize seats; everyone casts `ballot`; countdown settles. */
function settleVoteResult(game: DrivenGame): void {
  game.settle();
}

function proposeAndSettleVote(
  game: DrivenGame,
  ballot: 'approve' | 'reject',
  settleResult = true,
): void {
  const phase = game.state.phase;
  if (phase.kind !== 'nominate') throw new Error(`expected nominate, got ${phase.kind}`);
  const seats = Array.from({ length: phase.requiredSize }, (_, index) => index);
  game.actAs(game.state.leaderSeat, {
    actionId: avalonActionId(game.state),
    type: 'avalon.team.preselect',
    seats,
  });
  game.actAs(game.state.leaderSeat, {
    actionId: avalonActionId(game.state),
    type: 'avalon.team.propose',
    seats,
  });
  const count = game.state.config.numberOfPlayers;
  for (let seat = 0; seat < count; seat += 1) {
    game.actAs(seat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.vote',
      vote: ballot,
    });
  }
  game.settle();
  if (settleResult) settleVoteResult(game);
}

/** Every team member plays success; the countdown settles the quest. */
function playQuestAndSettle(game: DrivenGame, settleResult = true): void {
  const phase = game.state.phase;
  if (phase.kind !== 'quest') throw new Error(`expected quest, got ${phase.kind}`);
  for (const seat of phase.teamSeats) {
    game.actAs(seat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.quest.play',
      play: 'success',
    });
  }
  game.settle();
  if (settleResult) game.settle();
}

/** 5-player game after round 1: quest settled, back at nominate with the approval still projected. */
function midGameAfterFirstQuest(): DrivenGame {
  const game = drivenGame(5, []);
  proposeAndSettleVote(game, 'approve');
  playQuestAndSettle(game);
  const phase = game.state.phase;
  if (phase.kind !== 'nominate' || game.state.questHistory.length !== 1) {
    throw new Error('expected nominate with one settled quest');
  }
  if (game.state.lastVoteResult === null) throw new Error('expected a projected vote result');
  return game;
}

const ROOM: RoomRecord<'avalon'> = {
  roomCode: '1234',
  roomId: 'room-1234',
  gameType: 'avalon',
  hostUserId: 'host',
  createdAt: new Date(DRIVE_NOW),
};

/** Fake link whose room snapshot can be replaced mid-test, notifying subscribers like production. */
function createMutableSession(initialState: AvalonState, userId: string) {
  let revision = 1;
  const projection = projectAvalonStateForUser(initialState, userId);
  const link = createFakeRoomLink<AvalonView, AvalonPublicCommand>(
    readyLinkSnapshot({ room: ROOM, userId }, createRoomSnapshot(projection, revision)),
    async () => successfulRoomCommand(projection),
  );
  return {
    session: link,
    push(nextState: AvalonState) {
      revision += 1;
      link.publishRoom(createRoomSnapshot(projectAvalonStateForUser(nextState, userId), revision));
    },
  };
}

function screenElement(session: AvalonRoomSession) {
  return avalonRoomScreenElement(ROOM, session);
}

/** Pushes a snapshot inside an async act so passive effects (panel message
 * animations) flush against the live tree before the next interaction. */
/** A closed dialog leaves once its presence has run its frames (jsdom plays no exit animation). */
async function runExitFrames() {
  await act(() => vi.advanceTimersByTimeAsync(50));
}

async function pushState(push: (nextState: AvalonState) => void, nextState: AvalonState) {
  await act(async () => {
    push(nextState);
  });
}

/** Opens the header's menu and returns queries bound to its sheet, which mounts a frame later. */
async function openMenu(view: Pick<RenderResult, 'getByTestId'>) {
  fireEvent.click(view.getByTestId(TESTIDS.roomMenuButton));
  await act(() => vi.advanceTimersByTimeAsync(50));
  return within(view.getByTestId(TESTIDS.roomMenuSheet));
}

describe('AvalonRoomScreen interactions and reveal replay', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(DRIVE_NOW);
    mockAuthUserId = 'host';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['preselect', 'final'])('resets the %s team if reopened during exit', async (step) => {
    const game = drivenGame(5, []);
    const leader = game.state.leaderSeat;
    mockAuthUserId = seatUser(leader);
    const final = step === 'final';
    if (final) {
      game.actAs(leader, {
        type: 'avalon.team.preselect',
        actionId: avalonActionId(game.state),
        seats: [0, 1],
      });
    }
    const { session } = createMutableSession(game.state, mockAuthUserId);
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });
    const open = () =>
      fireEvent.click(
        view.getByTestId(final ? TESTIDS.avalonNominateSubmit : TESTIDS.avalonNominatePreselect),
      );
    const row = (seat: number) => view.getByTestId(TESTIDS.avalonTeamPickRow(seat));
    const selected = () =>
      [0, 1, 2, 3, 4].filter((seat) => row(seat).getAttribute('aria-checked') === 'true');
    const confirm = () => view.getByTestId(TESTIDS.avalonTeamPickConfirm);
    open();
    await runExitFrames();
    if (final) fireEvent.click(row(1));
    else fireEvent.click(row(0));
    fireEvent.click(row(2));
    const old = confirm();
    fireEvent.click(view.getByTestId(TESTIDS.avalonTeamPickCancel));
    expect(selected()).toEqual([0, 2]);
    open();
    await runExitFrames();
    expect(selected()).toEqual(final ? [0, 1] : []);
    fireEvent.click(old);
    expect(session.dispatch).not.toHaveBeenCalled();
    if (final) fireEvent.click(row(1));
    else {
      expect(confirm()).toBeDisabled();
      fireEvent.click(row(0));
    }
    fireEvent.click(row(3));
    fireEvent.click(confirm());
    await runExitFrames();
    expect(session.dispatch).toHaveBeenCalledTimes(1);
    expect(session.dispatch).toHaveBeenCalledWith(
      {
        type: final ? 'avalon.team.propose' : 'avalon.team.preselect',
        actionId: avalonActionId(game.state),
        seats: [0, 3],
      },
      expect.objectContaining({ controlledSeat: null }),
    );
  });

  it.each(['human', 'takeover'])(
    'drops a stale preselection sheet for the %s leader',
    async (mode) => {
      const game = drivenGame(5, mode === 'human' ? [] : [1, 2, 3, 4]);
      if (mode === 'takeover' && game.state.leaderSeat === 0) proposeAndSettleVote(game, 'reject');
      const leader = game.state.leaderSeat;
      mockAuthUserId = mode === 'human' ? seatUser(leader) : 'host';
      const { session, push } = createMutableSession(game.state, mockAuthUserId);
      const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });
      if (mode === 'takeover') {
        expect(leader).toBeGreaterThan(0);
        const bot = view.getByTestId(TESTIDS.seatTilePressable(leader));
        fireEvent.pointerDown(bot);
        await act(() => vi.advanceTimersByTimeAsync(500));
        fireEvent.pointerUp(bot);
        expect(view.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
      }
      fireEvent.click(view.getByTestId(TESTIDS.avalonNominatePreselect));
      await runExitFrames();
      const row = (seat: number) => view.getByTestId(TESTIDS.avalonTeamPickRow(seat));
      fireEvent.click(row(2));
      fireEvent.click(row(3));
      game.send({ type: 'room.profile.update', profile: { displayName: 'Renamed' } });
      await pushState(push, game.state);
      expect(row(2)).toHaveAttribute('aria-checked', 'true');
      expect(row(3)).toHaveAttribute('aria-checked', 'true');
      const old = view.getByTestId(TESTIDS.avalonTeamPickConfirm);
      game.actAs(leader, {
        type: 'avalon.team.preselect',
        actionId: avalonActionId(game.state),
        seats: [0, 1],
      });
      await pushState(push, game.state);
      fireEvent.click(old);
      await runExitFrames();
      expect(session.dispatch).not.toHaveBeenCalled();
      expect(view.queryByTestId(TESTIDS.avalonTeamPickModal)).toBeNull();
      fireEvent.click(view.getByTestId(TESTIDS.avalonNominateSubmit));
      await runExitFrames();
      expect(row(0)).toHaveAttribute('aria-checked', 'true');
      expect(row(1)).toHaveAttribute('aria-checked', 'true');
      expect(row(2)).toHaveAttribute('aria-checked', 'false');
      fireEvent.click(row(1));
      fireEvent.click(row(2));
      fireEvent.click(view.getByTestId(TESTIDS.avalonTeamPickConfirm));
      await runExitFrames();
      expect(session.dispatch).toHaveBeenCalledWith(
        { type: 'avalon.team.propose', actionId: avalonActionId(game.state), seats: [0, 2] },
        expect.objectContaining({ controlledSeat: mode === 'human' ? null : leader }),
      );
    },
  );

  it('moves configuration from the board to the lookup bar only after play begins', async () => {
    const game = drivenGame(5, []);
    const { session, push } = createMutableSession(game.viewingState, 'host');
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });

    expect(view.getByTestId(TESTIDS.roomGameSummaryTitle)).toHaveTextContent('本局板子');
    expect(view.getByRole('group', { name: '阿瓦隆（5人）' })).toBeVisible();
    expect(view.getByTestId(TESTIDS.roomBoardStatus)).toHaveTextContent('已发牌 · 5 人');
    // Collapsed once roles are dealt (docs/room-shell-contract.md).
    expect(
      within(view.getByTestId(TESTIDS.roomGameSummaryTitle)).getByRole('button'),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(view.queryByTestId(TESTIDS.roomConfigurationButton)).not.toBeInTheDocument();
    const menu = await openMenu(view);
    expect(menu.queryByRole('button', { name: '本局配置' })).not.toBeInTheDocument();

    await pushState(push, game.state);
    expect(view.queryByTestId(TESTIDS.roomGameSummaryTitle)).not.toBeInTheDocument();
    // The open menu leaves the page behind it inert, so the lookup is found by its test id.
    expect(
      within(view.getByTestId(TESTIDS.roomActionZoneLookups)).getByTestId(
        TESTIDS.roomConfigurationButton,
      ),
    ).toHaveTextContent('本局配置');
    expect(menu.queryByRole('button', { name: '本局配置' })).not.toBeInTheDocument();
  });

  it('asks in the action zone before revealing an identity card and records the view after acknowledgement', async () => {
    const game = drivenGame(5, []);
    const { session } = createMutableSession(game.viewingState, 'host');
    session.dispatch.mockResolvedValueOnce(
      successfulRoomCommand(projectAvalonStateForUser(game.viewingState, 'host'), 'role-viewed', 2),
    );
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });

    expect(view.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument();
    fireEvent.click(view.getByRole('button', { name: '查看身份' }));

    // 先问再看, asked in place: the action zone puts the question where the key was.
    expect(view.getByTestId(TESTIDS.roomActionZonePromptTitle)).toHaveTextContent('查看身份？');
    expect(alertStore.getSnapshot()).toBeNull();
    expect(view.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument();
    const reveal = view.getByTestId(TESTIDS.roomActionZoneConfirm);
    expect(reveal).toHaveTextContent('查看');
    // The confirm key ignores presses for a moment after it appears.
    await act(() => vi.advanceTimersByTimeAsync(ZONE_CONFIRM_ARM_DELAY_MS));
    expect(reveal).toHaveAttribute('data-armed', 'true');
    fireEvent.click(reveal);
    expect(view.getByTestId(TESTIDS.roleCardModal)).toBeVisible();
    expect(session.dispatch).not.toHaveBeenCalled();

    // The first reveal cannot be skipped: 「知道了」 works once its own entrance keyframe ends
    // (after the art has decoded; jsdom has no AnimationEvent, React listens for the prefixed one).
    const confirmKey = view.getByTestId(TESTIDS.roleCardConfirmButton);
    expect(confirmKey).toHaveAttribute('aria-disabled', 'true');
    await act(async () => {
      await Promise.resolve();
    });
    const confirmEntrance = confirmKey.closest('.identity-reveal-confirm');
    if (confirmEntrance === null) throw new Error('Missing the confirm key wrapper');
    fireEvent(confirmEntrance, new Event('webkitAnimationEnd', { bubbles: true }));
    expect(confirmKey).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(confirmKey);
    await act(async () => {
      await Promise.resolve();
    });
    expect(session.dispatch).toHaveBeenCalledWith(
      { type: 'avalon.role.viewed', gameSequence: game.viewingState.gameSequence },
      expect.objectContaining({ durable: true }),
    );
    await runExitFrames();
    expect(view.queryByTestId(TESTIDS.roleCardModal)).not.toBeInTheDocument();
  });

  it('stands the public match record in the lookup bar once the first proposal settled', async () => {
    const game = drivenGame(5, []);
    const { session, push } = createMutableSession(game.viewingState, 'host');
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });
    expect(view.queryByTestId(TESTIDS.avalonHistoryButton)).not.toBeInTheDocument();

    // Day one, before any proposal settled: there is no public record yet.
    await pushState(push, game.state);
    expect(view.queryByTestId(TESTIDS.avalonHistoryButton)).not.toBeInTheDocument();

    proposeAndSettleVote(game, 'approve');
    await pushState(push, game.state);
    expect(view.getByTestId(TESTIDS.avalonHistorySummary).tagName).not.toBe('BUTTON');
    const zone = within(view.getByTestId(TESTIDS.roomActionZone));
    fireEvent.click(zone.getByRole('button', { name: '对局记录' }));
    expect(view.getByRole('dialog', { name: '对局记录' })).toBeVisible();
    fireEvent.click(
      within(view.getByTestId(TESTIDS.avalonHistoryOverlay)).getByTestId(
        TESTIDS.roomDialogCloseButton,
      ),
    );
    await runExitFrames();
    expect(view.queryByRole('dialog', { name: '对局记录' })).not.toBeInTheDocument();
    const menu = await openMenu(view);
    expect(menu.queryByRole('button', { name: '对局记录' })).not.toBeInTheDocument();
  });

  it.each(['lady', 'assassin'] as const)(
    'keeps the match record and the menu’s entries available while the %s chooses a player',
    async (selection) => {
      const game = drivenGame(selection === 'lady' ? 9 : 5, []);
      const rounds = selection === 'lady' ? 2 : 3;
      for (let round = 0; round < rounds; round += 1) {
        proposeAndSettleVote(game, 'approve');
        playQuestAndSettle(game);
      }

      let activeSeat: number | undefined;
      if (selection === 'lady') {
        if (game.state.phase.kind !== 'lady') throw new Error('expected the lady phase');
        activeSeat = game.state.phase.holderSeat;
      } else {
        if (game.state.phase.kind !== 'assassin') throw new Error('expected the assassin phase');
        activeSeat = Array.from({ length: 5 }, (_, seat) => seat).find(
          (seat) => game.state.roles[seat] === 'assassin',
        );
      }
      if (activeSeat === undefined) throw new Error('expected the active player');

      const record = vi.spyOn(events, 'recordRoomEvent');
      mockAuthUserId = 'spectator';
      const spectator = render(
        screenElement(createMutableSession(game.state, mockAuthUserId).session),
        { wrapper: AvalonRoomTestProviders },
      );
      expect(record.mock.calls.some(([, event]) => event.type === 'room.action.ready')).toBe(false);
      spectator.unmount();
      mockAuthUserId = seatUser(activeSeat);
      const { session } = createMutableSession(game.state, mockAuthUserId);
      const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });

      const ready = record.mock.calls
        .map(([, event]) => event)
        .find((event) => event.type === 'room.action.ready');
      if (!ready || !('taskId' in ready) || !ready.taskId) throw new Error('missing seat task');
      const target = (activeSeat + 1) % 5;
      fireEvent.click(view.getByTestId(TESTIDS.seatTilePressable(target)));
      await act(() => vi.advanceTimersByTimeAsync(ZONE_CONFIRM_ARM_DELAY_MS));
      fireEvent.click(view.getByTestId(TESTIDS.roomActionZoneConfirm));
      await act(async () => {
        await Promise.resolve();
      });
      expect(session.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ seat: target }),
        expect.objectContaining({ taskId: ready.taskId }),
      );
      const checkpoints = record.mock.calls.flatMap(([, event]) =>
        event.type === 'room.interaction.checkpoint' && event.taskId === ready.taskId
          ? [event.stage]
          : [],
      );
      expect(checkpoints).toEqual(expect.arrayContaining(['mounted', 'confirm', 'armed']));
      const zone = within(view.getByTestId(TESTIDS.roomActionZone));
      expect(zone.getByRole('button', { name: '对局记录' })).toBeVisible();
      fireEvent.click(zone.getByRole('button', { name: '本局配置' }));
      expect(view.getByRole('dialog', { name: '本局配置' })).toBeVisible();
      const menu = await openMenu(view);
      expect(menu.getByTestId(TESTIDS.roomGuideButton('avalon'))).toBeVisible();
    },
  );

  it('keeps the host’s menu entries available while the host acts as the assassin', async () => {
    const game = drivenGame(5, [1, 2, 3, 4]);
    for (let round = 0; round < 3; round += 1) {
      proposeAndSettleVote(game, 'approve');
      playQuestAndSettle(game);
    }
    if (game.state.phase.kind !== 'assassin') throw new Error('expected the assassin phase');
    const assassinSeat = Array.from({ length: 5 }, (_, seat) => seat).find(
      (seat) => game.state.roles[seat] === 'assassin',
    );
    if (assassinSeat === undefined) throw new Error('expected the assassin');

    const { session } = createMutableSession(game.state, 'host');
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });
    if (assassinSeat !== 0) {
      const botSeat = view.getByTestId(TESTIDS.seatTilePressable(assassinSeat));
      fireEvent.pointerDown(botSeat);
      await act(async () => {
        vi.advanceTimersByTime(500);
      });
      fireEvent.pointerUp(botSeat);
      expect(view.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
    }

    expect(
      within(view.getByTestId(TESTIDS.roomActionZoneLookups)).getByRole('button', {
        name: '本局配置',
      }),
    ).toBeVisible();
    const menu = await openMenu(view);
    expect(menu.getByTestId(TESTIDS.restartButton)).toBeVisible();
  });

  it('does not replay the vote or quest result when entering mid-game', () => {
    const game = midGameAfterFirstQuest();
    const { session } = createMutableSession(game.state, 'host');
    const { queryByTestId, unmount } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();
    unmount();
  });

  it('keeps the vote result until the authoritative result deadline', async () => {
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { queryByTestId, getByTestId, rerender } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });

    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();

    proposeAndSettleVote(game, 'reject', false);
    await pushState(push, game.state);
    expect(getByTestId('avalon-vote-result-panel')).toBeTruthy();

    game.settle();
    await pushState(push, game.state);
    await runExitFrames();
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();

    rerender(screenElement(session));
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
  });

  it('shows a live vote result over the guide and restores the guide afterwards', async () => {
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { queryByTestId, getByTestId, getByRole } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    fireEvent.click(
      (await openMenu({ getByTestId })).getByTestId(TESTIDS.roomGuideButton('avalon')),
    );
    expect(getByRole('dialog', { name: '阿瓦隆玩法' })).toBeVisible();

    proposeAndSettleVote(game, 'reject', false);
    await pushState(push, game.state);
    expect(getByTestId('avalon-vote-result-panel')).toBeVisible();
    game.settle();
    await pushState(push, game.state);
    await runExitFrames();
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(getByRole('dialog', { name: '阿瓦隆玩法' })).toBeVisible();
  });

  it('defers the voting dialog until the guide is closed', async () => {
    const record = vi.spyOn(events, 'recordRoomEvent');
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { queryByTestId, getByTestId, getByRole } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    fireEvent.click(
      (await openMenu({ getByTestId })).getByTestId(TESTIDS.roomGuideButton('avalon')),
    );
    const phase = game.state.phase;
    if (phase.kind !== 'nominate') throw new Error('expected nominate');
    const seats = Array.from({ length: phase.requiredSize }, (_, seat) => seat);
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.preselect',
      seats,
    });
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.propose',
      seats,
    });
    record.mockClear();
    await pushState(push, game.state);
    expect(record.mock.calls.some(([, event]) => event.type === 'room.action.ready')).toBe(false);
    expect(
      record.mock.calls.some(
        ([, event]) => event.type === 'room.interaction.checkpoint' && event.stage === 'reading',
      ),
    ).toBe(true);
    expect(getByRole('dialog', { name: '阿瓦隆玩法' })).toBeVisible();
    expect(queryByTestId(TESTIDS.avalonVoteModal)).toBeNull();
    fireEvent.click(getByTestId(TESTIDS.roomDialogCloseButton));
    // Closing the guide releases the deferred dialog at once; run the presence frames.
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(getByTestId(TESTIDS.avalonVoteModal)).toBeVisible();
    expect(
      record.mock.calls.filter(([, event]) => event.type === 'room.action.ready'),
    ).toHaveLength(1);
  });

  it('defers the quest dialog until the guide is closed', async () => {
    const record = vi.spyOn(events, 'recordRoomEvent');
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { queryByTestId, getByTestId, getByRole } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    fireEvent.click(
      (await openMenu({ getByTestId })).getByTestId(TESTIDS.roomGuideButton('avalon')),
    );
    proposeAndSettleVote(game, 'approve');
    record.mockClear();
    await pushState(push, game.state);

    expect(record.mock.calls.some(([, event]) => event.type === 'room.action.ready')).toBe(false);
    expect(getByRole('dialog', { name: '阿瓦隆玩法' })).toBeVisible();
    expect(queryByTestId(TESTIDS.avalonQuestModal)).toBeNull();
    fireEvent.click(getByTestId(TESTIDS.roomDialogCloseButton));
    // Closing the guide releases the deferred dialog at once; run the presence frames.
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(getByTestId(TESTIDS.avalonQuestModal)).toBeVisible();
    expect(
      record.mock.calls.filter(([, event]) => event.type === 'room.action.ready'),
    ).toHaveLength(1);
  });

  it('reveals vote and quest settlements after entry in snapshot order, each exactly once', async () => {
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { queryByTestId, getByTestId } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();

    proposeAndSettleVote(game, 'approve', false);
    await pushState(push, game.state);
    expect(getByTestId('avalon-vote-result-panel')).toBeTruthy();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();
    settleVoteResult(game);
    await pushState(push, game.state);
    await runExitFrames();
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(getByTestId('avalon-quest-modal')).toBeVisible();

    playQuestAndSettle(game, false);
    await pushState(push, game.state);
    expect(getByTestId('avalon-quest-result-panel')).toBeTruthy();
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    game.settle();
    await pushState(push, game.state);
    await runExitFrames();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();
    expect(game.state.phase.kind).toBe('nominate');

    await pushState(push, game.state);
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();
  });

  it('shows an outstanding vote result on reconnect', () => {
    const game = midGameAfterFirstQuest();
    proposeAndSettleVote(game, 'approve', false);
    const { session } = createMutableSession(game.state, 'host');
    const { getByTestId, queryByTestId } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(getByTestId('avalon-vote-result-panel')).toBeVisible();
    expect(queryByTestId('avalon-vote-result-close')).toBeNull();
  });

  it('keeps the last ballot deadline across a changed vote and closing the dialog', async () => {
    const game = drivenGame(5, []);
    const { session, push } = createMutableSession(game.state, 'host');
    const view = render(screenElement(session), { wrapper: AvalonRoomTestProviders });
    const seats = [0, 1];
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.preselect',
      seats,
    });
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.propose',
      seats,
    });
    await pushState(push, game.state);
    for (let seat = 0; seat < 5; seat++)
      game.actAs(seat, {
        actionId: avalonActionId(game.state),
        type: 'avalon.team.vote',
        vote: 'approve',
      });
    await pushState(push, game.state);
    const modal = view.getByTestId(TESTIDS.avalonVoteModal);
    expect(within(modal).getByRole('timer')).toHaveTextContent('5 秒后揭晓');
    expect(view.queryByText('已投 5/5')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    game.actAs(0, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.vote',
      vote: 'reject',
    });
    await pushState(push, game.state);
    expect(within(modal).getByRole('timer')).toHaveTextContent('3 秒后揭晓');
    fireEvent.click(view.getByTestId(TESTIDS.avalonVoteClose));
    await runExitFrames();
    expect(view.getByRole('timer')).toHaveTextContent('3 秒后揭晓');
    expect(view.queryByText('已投 5/5')).toBeNull();
  });

  it('replaces an open voting dialog with the result without closing the new dialog', async () => {
    const game = midGameAfterFirstQuest();
    const { session, push } = createMutableSession(game.state, 'host');
    const { getByTestId, queryByTestId } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    const phase = game.state.phase;
    if (phase.kind !== 'nominate') throw new Error('expected nominate');
    const seats = Array.from({ length: phase.requiredSize }, (_, seat) => seat);
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.preselect',
      seats,
    });
    game.actAs(game.state.leaderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.team.propose',
      seats,
    });
    await pushState(push, game.state);
    expect(getByTestId('avalon-vote-modal')).toBeVisible();
    for (let seat = 0; seat < 5; seat += 1) {
      game.actAs(seat, {
        actionId: avalonActionId(game.state),
        type: 'avalon.team.vote',
        vote: 'approve',
      });
    }
    game.settle();
    await pushState(push, game.state);
    await runExitFrames();
    expect(queryByTestId('avalon-vote-modal')).toBeNull();
    expect(getByTestId('avalon-vote-result-panel')).toBeVisible();
  });

  it('does not replay any of the three results when entering with all of them projected', async () => {
    // 9-player game: lady of the lake activates after quests 2-4, so this
    // snapshot carries a vote result, two quest entries and a lady result.
    const game = drivenGame(9, []);
    proposeAndSettleVote(game, 'approve');
    playQuestAndSettle(game);
    proposeAndSettleVote(game, 'approve');
    playQuestAndSettle(game);
    if (game.state.phase.kind !== 'lady') throw new Error('expected the lady phase');
    const holderSeat = game.state.phase.holderSeat;
    const targetSeat = (holderSeat + 1) % 9;
    game.actAs(holderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.lady.check',
      seat: targetSeat,
    });
    game.actAs(holderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.lady.acknowledge',
    });
    if (game.state.ladyHistory.at(-1)?.targetSeat !== targetSeat) {
      throw new Error('expected the lady check in public history');
    }
    if (game.state.lastVoteResult === null) throw new Error('expected a projected vote result');
    if (game.state.questHistory.length !== 2) throw new Error('expected two settled quests');

    mockAuthUserId = seatUser(holderSeat);
    const { session, push } = createMutableSession(game.state, mockAuthUserId);
    const { queryByTestId } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(queryByTestId('avalon-vote-result-panel')).toBeNull();
    expect(queryByTestId('avalon-quest-result-panel')).toBeNull();
    expect(queryByTestId('avalon-lady-result-modal')).toBeNull();

    expect(queryByTestId('avalon-lady-result-open')).toBeNull();
    await pushState(push, game.state);
    expect(queryByTestId('avalon-lady-result-modal')).toBeNull();
  });

  it('reveals a lady result produced after entry', async () => {
    const game = drivenGame(9, []);
    proposeAndSettleVote(game, 'approve');
    playQuestAndSettle(game);
    proposeAndSettleVote(game, 'approve');
    playQuestAndSettle(game);
    if (game.state.phase.kind !== 'lady') throw new Error('expected the lady phase');
    const holderSeat = game.state.phase.holderSeat;
    const targetSeat = (holderSeat + 1) % 9;

    mockAuthUserId = seatUser(holderSeat);
    const { session, push } = createMutableSession(game.state, mockAuthUserId);
    const { queryByTestId, getByTestId, unmount } = render(screenElement(session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(queryByTestId('avalon-lady-result-modal')).toBeNull();

    game.actAs(holderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.lady.check',
      seat: targetSeat,
    });
    await pushState(push, game.state);
    expect(getByTestId('avalon-lady-result-modal')).toBeTruthy();
    unmount();
    const reconnected = createMutableSession(game.state, mockAuthUserId);
    const resumed = render(screenElement(reconnected.session), {
      wrapper: AvalonRoomTestProviders,
    });
    expect(resumed.getByTestId('avalon-lady-result-modal')).toBeVisible();
    game.actAs(holderSeat, {
      actionId: avalonActionId(game.state),
      type: 'avalon.lady.acknowledge',
    });
    await pushState(reconnected.push, game.state);
    await runExitFrames();
    expect(resumed.queryByTestId('avalon-lady-result-modal')).toBeNull();
  });
});
