/** Public room projections must conceal live identities and distinguish test controls. */

import {
  getUndercoverUserSeat,
  type UndercoverCommand,
  undercoverEngine,
  type UndercoverPublicCommand,
  type UndercoverState,
} from '@game-judge/game-engine/games/undercover/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { act, renderHook } from '@testing-library/react';

import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import { createBotTakeoverCapability } from '@/features/room/model/RoomCapabilities';
import { lookupAccessibleName } from '@/features/room/model/roomLookupSlot';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { hostMoveActions, hostTaskAction, hostTaskBody } from '@/test-utils/hostTask';
import { assertRoomKeyKind, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { playUndercoverTestRound } from '@/test-utils/undercoverState';
import { TESTIDS } from '@/testids';

import type { UndercoverRoomSession } from '../../model/UndercoverRoomSession';
import { undercoverReview } from '../../review/undercoverReview';
import {
  type UndercoverRoundControls,
  useUndercoverRoundControls,
} from '../hooks/useUndercoverRoundControls';
import { createUndercoverPlayerActions } from '../undercoverActionModels';
import {
  createUndercoverBoardInfoSections,
  createUndercoverHostManagement,
  createUndercoverRoomCapabilities,
  createUndercoverRoomShellModel,
  createUndercoverSeatDataSource,
} from '../undercoverRoomAdapter';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showNoticeToast: vi.fn() }));

/** Sets the page visibility and notifies listeners, as a browser does when the tab is hidden. */
function setDocumentVisibility(visibility: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibility });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});

/** Mirrors useReadyRoomSession.submit on a bare session mock so dispatch assertions stay exact. */
const submitVia =
  (session: UndercoverRoomSession) =>
  (label: string, command: UndercoverPublicCommand, options?: { controlledSeat?: number | null }) =>
    session
      .dispatch(command, { controlledSeat: options?.controlledSeat ?? null, label, durable: false })
      .then((outcome) => outcome.kind === 'committed');

function dispatch(state: UndercoverState, command: UndercoverCommand, isSystem = false) {
  const execution = { nowMs: 1, commandId: 'start', randomSeed: 'test' };
  const decision = undercoverEngine.decide(
    state,
    command,
    isSystem
      ? { ...execution, actor: { kind: 'system', effectId: 'selection' }, controlledSeat: null }
      : { ...execution, actor: { kind: 'user', userId: 'host' }, controlledSeat: null },
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  return undercoverEngine.normalize(decision.events.reduce(undercoverEngine.evolve, state));
}

/** The entry the room derives for this state from the real review contribution. */
function reviewEntryFor(state: UndercoverState): RoomReviewEntry | null {
  const availability = undercoverReview.resolve({
    state,
    viewer: { userId: 'host', isHost: true, seat: 0 },
    roomCode: '1234',
  });
  return availability.kind === 'available' ? { isEnabled: true, onPress: vi.fn() } : null;
}

function createViewingState() {
  let state = undercoverEngine.createInitialState(
    { numberOfPlayers: 6, hasBlank: true, includesAdultWords: false },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  state = dispatch(state, { type: 'room.seat.fillBots' });
  state = dispatch(state, { type: 'undercover.roles.assign', shouldAllowRepeated: false });
  state = dispatch(
    state,
    {
      type: 'undercover.round.complete',
      roundId: 'undercover-round:start',
      wordPair: { id: 'pair', wordA: 'Milk', wordB: 'Tea' },
    },
    true,
  );
  return state;
}

/** Plays the dealt round to its end: undercover and blank seats are revealed until a side wins. */
function createEndedState() {
  let state = createViewingState();
  const roundId = state.round!.roundId;
  state = dispatch(state, { type: 'undercover.role.viewed', roundId });
  state = dispatch(state, { type: 'undercover.bots.markAllBotsViewed', roundId });
  state = dispatch(state, { type: 'undercover.game.begin', roundId });
  while (state.phase === 'ongoing') {
    const revealed = state.round.revelations.map((revelation) => revelation.seat);
    const seat = state.round.roles.findIndex(
      (role, index) => role !== 'civilian' && !revealed.includes(index),
    );
    state = dispatch(state, {
      type: 'undercover.round.reveal',
      revelationIndex: state.round.revelations.length,
      roundId,
      seat,
    });
  }
  return state;
}

it('allows sharing while identities are being viewed but not after the game ends', () => {
  for (const [state, expected] of [
    [createViewingState(), true],
    [createEndedState(), false],
  ] as const) {
    const capabilities = createUndercoverRoomCapabilities({
      state,
      isHost: false,
      mySeat: 0,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: vi.fn(),
      openProfile: vi.fn(),
      takeOverBots: createBotTakeoverCapability(false, vi.fn()),
    });
    expect(capabilities.canShareRoom.isAllowed).toBe(expected);
  }
});

it('conceals roles and words while everyone views their cards', () => {
  const state = createViewingState();
  const source = createUndercoverSeatDataSource({
    state,
    revision: 4,
    myUserId: 'host',
    controlledSeat: 1,
    selectedSeat: null,
    isSelecting: false,
  });
  for (let seat = 0; seat < source.count; seat += 1)
    expect(source.getSeat(seat).secondaryLabel).toBeNull();
  expect(source.getSeat(1).highlight).toBe('controlled');
  expect(getUndercoverUserSeat(state, 'host')).toBe(0);
  expect(getUndercoverUserSeat(state, 'visitor')).toBeNull();
});

it('conceals cards on control changes, backgrounding and remount', () => {
  const state = createViewingState();
  const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
  const { result, rerender, unmount } = renderHook<
    UndercoverRoundControls,
    { currentState: UndercoverState; controlledSeat: number | null }
  >(
    ({
      currentState,
      controlledSeat,
    }: {
      currentState: UndercoverState;
      controlledSeat: number | null;
    }) =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state: currentState,
        userId: 'host',
        controlledSeat: controlledSeat,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    { initialProps: { currentState: state, controlledSeat: null } },
  );
  // The word-card action declares 先问再看; `openCard` runs once the viewer has agreed.
  const revealCard = () => act(() => result.current.openCard());
  expect(result.current.card).toBeNull();
  revealCard();
  expect(result.current.card).toMatchObject({ seat: 0 });
  rerender({ currentState: state, controlledSeat: 1 });
  expect(result.current.card).toBeNull();
  revealCard();
  expect(result.current.card).toMatchObject({ seat: 1 });
  rerender({ currentState: state, controlledSeat: null });
  expect(result.current.card).toBeNull();
  revealCard();
  act(() => setDocumentVisibility('hidden'));
  expect(result.current.card).toBeNull();
  act(() => setDocumentVisibility('visible'));
  revealCard();
  unmount();
  const remounted = renderHook(() =>
    useUndercoverRoundControls({
      selectionTask: undefined,
      state: state,
      userId: 'host',
      controlledSeat: null,
      submit: submitVia(session),
      commands: testKeyGroup(),
    }),
  );
  expect(remounted.result.current.card).toBeNull();
  remounted.unmount();
});

it('does not show a card the viewer agreed to before the permitted card changed', () => {
  const state = createViewingState();
  const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
  const { result, rerender } = renderHook<
    UndercoverRoundControls,
    { currentState: UndercoverState; controlledSeat: number | null }
  >(
    ({ currentState, controlledSeat }) =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state: currentState,
        userId: 'host',
        controlledSeat,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    { initialProps: { currentState: state, controlledSeat: null } },
  );
  const openAgreedCard = result.current.openCard;

  rerender({ currentState: state, controlledSeat: 1 });
  act(() => openAgreedCard());

  expect(result.current.card).toBeNull();
});

it('offers unseated host bot filling and bulk viewing only while bots remain unconfirmed', () => {
  const state = createViewingState();
  const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
  const { result } = renderHook(() =>
    useUndercoverRoundControls({
      selectionTask: undefined,
      state: state,
      userId: 'host',
      controlledSeat: null,
      submit: submitVia(session),
      commands: testKeyGroup(),
    }),
  );
  const capabilities = createUndercoverRoomCapabilities({
    state,
    isHost: true,
    mySeat: null,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    shareRoom: vi.fn(),
    openProfile: vi.fn(),
    takeOverBots: createBotTakeoverCapability(true, vi.fn()),
  });
  const lobby = dispatch(state, {
    type: 'undercover.game.restart',
    roundId: state.round!.roundId,
    wasEnded: false,
  });
  const empty = dispatch(lobby, { type: 'room.seat.clear' });
  const unseatedCapabilities = createUndercoverRoomCapabilities({
    state: empty,
    isHost: true,
    mySeat: null,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    shareRoom: vi.fn(),
    openProfile: vi.fn(),
    takeOverBots: createBotTakeoverCapability(true, vi.fn()),
  });
  expect(unseatedCapabilities.canFillBots.isAllowed).toBe(true);
  expect(
    createUndercoverHostManagement({
      state,
      capabilities,
      controls: result.current,
    })?.actions,
  ).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'mark-bots-viewed' })]));
  const confirmed = dispatch(state, {
    type: 'undercover.bots.markAllBotsViewed',
    roundId: state.round!.roundId,
  });
  expect(
    createUndercoverHostManagement({
      state: confirmed,
      capabilities,
      controls: result.current,
    })?.actions,
  ).not.toEqual(expect.arrayContaining([expect.objectContaining({ key: 'mark-bots-viewed' })]));
});

it('selects directly for confirmation, cancels without submission and retires the previous window', async () => {
  let state = createViewingState();
  const roundId = state.round!.roundId;
  state = dispatch(state, { type: 'undercover.bots.markAllBotsViewed', roundId });
  state = dispatch(state, { type: 'undercover.role.viewed', roundId });
  state = dispatch(state, { type: 'undercover.game.begin', roundId });
  const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
  const { result, rerender } = renderHook(
    ({ currentState }: { currentState: UndercoverState }) =>
      useUndercoverRoundControls({
        selectionTask:
          currentState.phase === 'ongoing'
            ? {
                scope: JSON.stringify([
                  currentState.round.roundId,
                  currentState.round.revelations.length,
                ]),
                canSelect: true,
              }
            : undefined,
        state: currentState,
        userId: 'host',
        controlledSeat: 1,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    { initialProps: { currentState: state } },
  );
  act(() => result.current.selectSeat(1));
  expect(result.current.selectedSeat).toBe(1);
  expect(
    createUndercoverSeatDataSource({
      state,
      revision: 1,
      myUserId: 'host',
      controlledSeat: 1,
      selectedSeat: 1,
      isSelecting: true,
    }).getSeat(1).highlight,
  ).toBe('selected');
  // Choosing who is out runs on the seats for the whole phase; the host keeps their own word card.
  expect(
    createUndercoverPlayerActions(
      result.current,
      state,
      { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
      null,
    ).actions.map((action) => action.key),
  ).toEqual(['card']);
  // The taken-over seat names the step key in full; the cell shows 查看词卡 and reads the seat after
  // it, so the visible text leads the accessible name (WCAG 2.5.3).
  const [card] = createUndercoverPlayerActions(
    result.current,
    state,
    { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
    null,
  ).actions;
  if (card?.slot === undefined) throw new Error('Expected the word card to carry a lookup slot');
  expect([card.label, card.slot.label, lookupAccessibleName(card.slot)]).toEqual([
    `查看${formatSeat(1)}词卡`,
    '查看词卡',
    `查看词卡（${formatSeat(1)}）`,
  ]);
  const capabilities = createUndercoverRoomCapabilities({
    state,
    isHost: true,
    mySeat: 0,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    shareRoom: vi.fn(),
    openProfile: vi.fn(),
    takeOverBots: createBotTakeoverCapability(true, vi.fn()),
  });
  // The elimination is the host's task: the seats are live, with no key to enter or leave a mode.
  const selection = createUndercoverHostManagement({
    state,
    capabilities,
    controls: result.current,
  });
  expect(selection.pendingActionKeys).toEqual([]);
  expect(selection.task).toEqual({ kind: 'message', text: '点座位选择出局的玩家' });
  act(() => result.current.cancelRevelation());
  expect(result.current.isSelecting).toBe(true);
  expect(result.current.selectedSeat).toBeNull();
  expect(session.dispatch).not.toHaveBeenCalled();
  act(() => result.current.selectSeat(2));
  const late = result.current.revealKey;
  rerender({ currentState: { ...state } });
  expect(result.current.selectedSeat).toBe(2);
  const eliminated = dispatch(state, {
    type: 'undercover.round.reveal',
    revelationIndex: 0,
    roundId,
    seat: 1,
  });
  rerender({ currentState: eliminated });
  await act(async () => {
    await late.action();
  });
  expect(session.dispatch).not.toHaveBeenCalled();
  expect(result.current.selectedSeat).toBeNull();
  expect(
    createUndercoverSeatDataSource({
      state: eliminated,
      revision: 2,
      myUserId: 'host',
      controlledSeat: 1,
      selectedSeat: null,
      isSelecting: true,
    }).getSeat(1).disabledReason,
  ).toBe('该玩家已出局');
  act(() => result.current.selectSeat(1));
  expect(result.current.selectedSeat).toBeNull();
});

it('restarts a confirmed round with its identity and completion boundary', async () => {
  const state = createViewingState();
  if (state.round === null) throw new Error('Expected round');
  const session = {
    dispatch: vi.fn().mockResolvedValue({ kind: 'committed', outcome: { kind: 'success' } }),
  } as unknown as UndercoverRoomSession;
  const { result } = renderHook<UndercoverRoundControls, { currentState: UndercoverState }>(
    ({ currentState }) =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state: currentState,
        userId: 'host',
        controlledSeat: null,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    { initialProps: { currentState: state } },
  );
  await act(async () => {
    await result.current.restart(HOST_ACTION_KEYS.restart);
  });
  expect(session.dispatch).toHaveBeenCalledWith(
    { type: 'undercover.game.restart', roundId: state.round.roundId, wasEnded: false },
    { controlledSeat: null, label: '重新开始', durable: false },
  );
});

it('allows repeated words with one round-bound command after confirmation', async () => {
  const preparing = playUndercoverTestRound('preparing');
  if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
  const failed = dispatch(
    preparing,
    {
      type: 'undercover.round.failPreparation',
      roundId: preparing.pendingRound.roundId,
      failureCode: 'inventoryExhausted',
    },
    true,
  );
  const session = {
    dispatch: vi.fn().mockResolvedValue({ kind: 'committed', outcome: { kind: 'success' } }),
  } as unknown as UndercoverRoomSession;
  const { result } = renderHook(() =>
    useUndercoverRoundControls({
      selectionTask: undefined,
      state: failed,
      userId: 'host',
      controlledSeat: null,
      submit: submitVia(session),
      commands: testKeyGroup(),
    }),
  );
  await act(async () => result.current.allowRepeated('allow-repeated'));
  expect(session.dispatch).toHaveBeenCalledTimes(1);
  expect(session.dispatch).toHaveBeenCalledWith(
    { type: 'undercover.round.allowRepeated', roundId: preparing.pendingRound.roundId },
    { controlledSeat: null, label: '允许重复词对', durable: false },
  );
});

describe('createUndercoverBoardInfoSections', () => {
  it('builds undercover and civilian sections without a blank section', () => {
    const sections = createUndercoverBoardInfoSections({
      roleCounts: { undercover: 1, civilian: 5, blank: 0 },
      hasBlank: false,
    });
    expect(sections.map((section) => section.title)).toEqual(['卧底', '平民']);
    expect(sections[0]?.items[0]).toMatchObject({ roleId: 'undercover', count: 1 });
    expect(sections[1]?.items[0]).toMatchObject({ roleId: 'civilian', count: 5 });
  });

  it('appends the blank section only for blank games', () => {
    const sections = createUndercoverBoardInfoSections({
      roleCounts: { undercover: 1, civilian: 4, blank: 1 },
      hasBlank: true,
    });
    expect(sections.map((section) => section.title)).toEqual(['卧底', '平民', '白板']);
    expect(sections[2]?.items[0]).toMatchObject({ roleId: 'blank', count: 1 });
  });
});

describe('createUndercoverRoomShellModel', () => {
  function createLobbyState() {
    let state = undercoverEngine.createInitialState(
      { numberOfPlayers: 6, hasBlank: true, includesAdultWords: false },
      { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
    );
    state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
    state = dispatch(state, { type: 'room.seat.fillBots' });
    return state;
  }

  const controls: UndercoverRoundControls = {
    controlledSeat: null,
    card: null,
    entrance: 'review',
    canViewCard: false,
    shouldConfirm: false,
    openCard: vi.fn(),
    closeCard: vi.fn(),
    acknowledgeKey: { onClick: vi.fn() },
    markAllBotsViewed: vi.fn(),
    begin: vi.fn(),
    isSelecting: false,
    selectedSeat: null,
    openingKey: 'closed',
    revealKey: { key: 'undercover-reveal', label: '揭晓并出局', action: vi.fn() },
    selectSeat: vi.fn(),
    cancelRevelation: vi.fn(),
    start: vi.fn(),
    retry: vi.fn(),
    restart: vi.fn(),
    allowRepeated: vi.fn(),
  };

  it('assembles the shell from the hook projections (AU-01 characterization)', () => {
    const state = createLobbyState();
    const capabilities = createUndercoverRoomCapabilities({
      state,
      isHost: true,
      mySeat: 0,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: vi.fn(),
      openProfile: vi.fn(),
      takeOverBots: createBotTakeoverCapability(true, vi.fn()),
    });
    const share = {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    };
    const connection = {
      status: { kind: 'live' as const },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    };
    const onSeatPress = vi.fn();
    const onBotSeatLongPress = vi.fn();
    const model = createUndercoverRoomShellModel({
      roomCode: '1234',
      viewer: { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
      capabilities,
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: { normalPacks: 1, goldenPacks: 1 },
      onUserActionPress: vi.fn(),
      connection,
      state,
      revision: 3,
      controlledSeat: null,
      selectedSeat: null,
      isSelecting: false,
      seatsVisuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress,
      seatConfirmation: null,
      profile: null,
      share,
      controls,
      commands: testKeyGroup(),
      review: null,
      release: vi.fn(),
    });
    expect(model.roomCode).toBe('1234');
    expect(model.capabilities).toBe(capabilities);
    expect(model.header.userAction?.packCount).toBe(2);
    expect(model.connection).toBe(connection);
    expect(model.seats.source.count).toBe(6);
    expect(model.seats.onSeatPress).toBe(onSeatPress);
    expect(model.seats.onBotSeatLongPress).toBe(onBotSeatLongPress);
    expect(model.playerActions).toEqual(
      createUndercoverPlayerActions(
        controls,
        state,
        { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
        null,
      ),
    );
    expect(model.hostManagement).not.toBeNull();
    // No takeover is active: no banner renders.
    expect(model.controlledSeat).toBeNull();
    expect(model.share).toBe(share);
    // The shell phase anchor carries the UndercoverState phase verbatim.
    expect(model.phase).toBe('lobby');
  });

  it('draws the lobby start busy while its own deal is in flight, held by any other', () => {
    const state = createLobbyState();
    const capabilities = createUndercoverRoomCapabilities({
      state,
      isHost: true,
      mySeat: 0,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: vi.fn(),
      openProfile: vi.fn(),
      takeOverBots: createBotTakeoverCapability(true, vi.fn()),
    });
    const start = createUndercoverHostManagement({ state, capabilities, controls }).actions.find(
      (action) => action.key === 'assign-roles',
    );
    expect(start?.label).toBe('分配角色');
    // The room IS full — the flight, not a seat shortage, is what holds it; no handler either way.
    const whileRunning = (pendingKey: string) =>
      roomKeyState(start, { inFlight: true, pendingKey });
    expect(whileRunning('assign-roles')).toEqual({ kind: 'busy' });
    expect(whileRunning('fill-bots')).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('exposes the viewing phase on the shell model', () => {
    const state = createViewingState();
    const model = createUndercoverRoomShellModel({
      roomCode: '1234',
      viewer: { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
      capabilities: createUndercoverRoomCapabilities({
        state,
        isHost: true,
        mySeat: 0,
        requestTakeSeat: vi.fn(),
        requestMoveSeat: vi.fn(),
        leaveSeat: vi.fn(),
        kickSeat: vi.fn(),
        clearSeats: vi.fn(),
        fillBots: vi.fn(),
        configureGame: vi.fn(),
        shareRoom: vi.fn(),
        openProfile: vi.fn(),
        takeOverBots: createBotTakeoverCapability(true, vi.fn()),
      }),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' as const },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state,
      revision: 3,
      controlledSeat: null,
      selectedSeat: null,
      isSelecting: false,
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: vi.fn(),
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
      controls,
      commands: testKeyGroup(),
      review: null,
      release: vi.fn(),
    });
    expect(model.phase).toBe('viewing');
  });
});

it('clears the self-hint once every seat has viewed', () => {
  const viewing = createViewingState();
  const roundId = viewing.round!.roundId;
  const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
  const { result, rerender, unmount } = renderHook(
    ({ currentState }: { currentState: UndercoverState }) =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state: currentState,
        userId: 'host',
        controlledSeat: null,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    { initialProps: { currentState: viewing } },
  );
  // 本人未确认：底部只出一处提示，指向查看按钮（展示契约 self-hint 态）。
  expect(
    createUndercoverPlayerActions(
      result.current,
      viewing,
      { userId: 'host', isHost: true, seat: getUndercoverUserSeat(viewing, 'host') },
      null,
    ),
  ).toMatchObject({
    message: '请点击「查看词卡」',
  });
  const viewingBottom = createUndercoverPlayerActions(
    result.current,
    viewing,
    { userId: 'host', isHost: true, seat: getUndercoverUserSeat(viewing, 'host') },
    null,
  );
  expect(viewingBottom.actions).toMatchObject([
    {
      key: 'card',
      label: '查看词卡',
      testID: TESTIDS.roomViewIdentityButton,
      press: { kind: 'open' },
      standing: 'awaited',
    },
  ]);
  let state = dispatch(viewing, { type: 'undercover.role.viewed', roundId });
  state = dispatch(state, { type: 'undercover.bots.markAllBotsViewed', roundId });
  expect(state.round!.confirmedSeats).toHaveLength(6);
  rerender({ currentState: state });
  expect(
    createUndercoverPlayerActions(
      result.current,
      state,
      { userId: 'host', isHost: true, seat: getUndercoverUserSeat(state, 'host') },
      null,
    ),
  ).toMatchObject({ message: null });
  unmount();
});

describe('createUndercoverHostManagement task body', () => {
  const buildFor = (state: UndercoverState) => {
    const session = { dispatch: vi.fn() } as unknown as UndercoverRoomSession;
    const { result } = renderHook(() =>
      useUndercoverRoundControls({
        selectionTask: undefined,
        state: state,
        userId: 'host',
        controlledSeat: null,
        submit: submitVia(session),
        commands: testKeyGroup(),
      }),
    );
    const shareRoom = vi.fn();
    const capabilities = createUndercoverRoomCapabilities({
      state,
      isHost: true,
      mySeat: 0,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom,
      openProfile: vi.fn(),
      takeOverBots: createBotTakeoverCapability(true, vi.fn()),
    });
    const model = createUndercoverHostManagement({
      state,
      capabilities,
      controls: result.current,
    });
    return { model, shareRoom };
  };

  const lobbyState = (fill: boolean) => {
    let state = undercoverEngine.createInitialState(
      { numberOfPlayers: 6, hasBlank: true, includesAdultWords: false },
      { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
    );
    state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
    if (fill) state = dispatch(state, { type: 'room.seat.fillBots' });
    return state;
  };

  it('blocks the round start in a non-full lobby with a seat-count reason', () => {
    const { model } = buildFor(lobbyState(false));
    const step = hostTaskAction(model);
    expect(step).toMatchObject({ key: 'assign-roles', label: '分配角色' });
    assertRoomKeyKind(step, 'blocked');
    expect(roomKeyState(step)).toEqual({ kind: 'blocked', reason: '座位尚未坐满（还差 5 人）' });
    // The panel caption renders the same player-facing reason; the
    // bot-mentioning command-failure copy must never reach it.
    const startAction = model.actions.find((action) => action.key === 'assign-roles');
    assertRoomKeyKind(startAction, 'blocked');
    expect(roomKeyState(startAction)).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 5 人）',
    });
    expect(JSON.stringify(roomKeyState(startAction))).not.toContain('机器人');
  });

  it('offers the round start once the room is full, with its confirmation declared', () => {
    const { model } = buildFor(lobbyState(true));
    const step = hostTaskAction(model);
    assertRoomKeyKind(step, 'ready');
    expect(step.confirmation).toEqual({
      title: '分配角色？',
      body: '将为每位玩家分配词卡',
    });
  });

  it('blocks game start while cards are unviewed, then offers it once all are confirmed', () => {
    const viewing = createViewingState();
    const blockedBuild = buildFor(viewing);
    expect(blockedBuild.model.pendingActionKeys).toEqual([]);
    const blocked = hostTaskAction(blockedBuild.model);
    expect(blocked).toMatchObject({ key: 'start-game', label: '开始游戏' });
    assertRoomKeyKind(blocked, 'blocked');
    expect(roomKeyState(blocked)).toEqual({
      kind: 'blocked',
      reason: '0/6 位玩家已查看词卡，等待剩余玩家',
    });

    const roundId = viewing.round!.roundId;
    let confirmed = dispatch(viewing, { type: 'undercover.role.viewed', roundId });
    expect(buildFor(confirmed).model.pendingActionKeys).toEqual(['start-game']);
    confirmed = dispatch(confirmed, { type: 'undercover.bots.markAllBotsViewed', roundId });
    const ready = hostTaskAction(buildFor(confirmed).model);
    assertRoomKeyKind(ready, 'ready');
  });

  it('opens the begin gate over the participant set, not the raw record count (B-4)', () => {
    const viewing = createViewingState();
    const roundId = viewing.round!.roundId;
    let confirmed = dispatch(viewing, { type: 'undercover.role.viewed', roundId });
    confirmed = dispatch(confirmed, { type: 'undercover.bots.markAllBotsViewed', roundId });
    // Seat 5 is vacated with its confirmation record dropped: five
    // participants remain, all confirmed. The engine checkpoint
    // (haveAllViewed over the participant set) opens here; the old
    // client predicate — confirmedSeats.length === numberOfPlayers —
    // stayed closed on this state.
    if (confirmed.phase !== 'viewing') throw new Error('expected a viewing state');
    const state: UndercoverState = {
      ...confirmed,
      roster: { ...confirmed.roster, 5: null },
      round: { ...confirmed.round, confirmedSeats: [0, 1, 2, 3, 4] },
    };
    const ready = hostTaskAction(buildFor(state).model);
    assertRoomKeyKind(ready, 'ready');
    expect(ready).toMatchObject({ key: 'start-game', label: '开始游戏' });
  });

  it('closes a completed round on an available, destructive restart', () => {
    const { model } = buildFor(createEndedState());
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'restart', standing: 'available' }],
    });
    expect(model.actions.map((action) => action.key)).toEqual(['restart']);
    const body = hostTaskBody(model);
    if (body?.kind !== 'moves') throw new Error('expected a moves task body');
    expect(hostMoveActions(body).map((action) => action.label)).toEqual(['重新开始']);
    const [restart] = hostMoveActions(body);
    assertRoomKeyKind(restart, 'ready');
    expect(restart.confirmation).toEqual({
      title: '重新开始？',
      body: '之后可能无法查看复盘。',
      facts: [
        ['清除', '本局进度'],
        ['保留', '座位、配置和已用词记录'],
        ['结算', '本局已结算，奖励不会撤销。'],
      ],
      tone: 'danger',
      confirmLabel: '重新开始',
    });
  });
});

describe('createUndercoverPlayerActions phase messages (PR-B G-1/G-7/G-9)', () => {
  const idleControls: UndercoverRoundControls = {
    controlledSeat: null,
    card: null,
    entrance: 'review',
    canViewCard: false,
    shouldConfirm: false,
    openCard: vi.fn(),
    closeCard: vi.fn(),
    acknowledgeKey: { onClick: vi.fn() },
    markAllBotsViewed: vi.fn(),
    begin: vi.fn(),
    isSelecting: false,
    selectedSeat: null,
    openingKey: 'closed',
    revealKey: { key: 'undercover-reveal', label: '揭晓并出局', action: vi.fn() },
    selectSeat: vi.fn(),
    cancelRevelation: vi.fn(),
    start: vi.fn(),
    retry: vi.fn(),
    restart: vi.fn(),
    allowRepeated: vi.fn(),
  };

  function createLobbyState() {
    let state = undercoverEngine.createInitialState(
      { numberOfPlayers: 6, hasBlank: true, includesAdultWords: false },
      { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
    );
    state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
    state = dispatch(state, { type: 'room.seat.fillBots' });
    return state;
  }

  function createOngoingState() {
    let state = createViewingState();
    const roundId = state.round!.roundId;
    state = dispatch(state, { type: 'undercover.role.viewed', roundId });
    state = dispatch(state, { type: 'undercover.bots.markAllBotsViewed', roundId });
    state = dispatch(state, { type: 'undercover.game.begin', roundId });
    return state;
  }

  it('shows the shared lobby wait to a seated non-host player only', () => {
    const state = createLobbyState();
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'u1', isHost: false, seat: 2 },
        null,
      ).message,
    ).toBe('等待房主开始游戏');
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'host', isHost: true, seat: 0 },
        null,
      ).message,
    ).toBeNull();
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'u1', isHost: false, seat: null },
        null,
      ).message,
    ).toBeNull();
  });

  it('shows the preparing status while words are prepared', () => {
    const state = dispatch(createLobbyState(), {
      type: 'undercover.roles.assign',
      shouldAllowRepeated: false,
    });
    expect(state.phase).toBe('preparing');
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'u1', isHost: false, seat: 2 },
        null,
      ).message,
    ).toBe('正在准备词语');
  });

  it('keeps the three failure reasons distinct for players and bare for the host', () => {
    const preparing = dispatch(createLobbyState(), {
      type: 'undercover.roles.assign',
      shouldAllowRepeated: false,
    });
    if (preparing.phase !== 'preparing') throw new Error('Expected preparing');
    const failed = (
      failureCode: 'selectionFailed' | 'inventoryEmpty' | 'inventoryExhausted',
    ): UndercoverState => ({ ...preparing, phase: 'preparationFailed', failureCode });
    const player = { userId: 'u1', isHost: false, seat: 2 };
    const host = { userId: 'host', isHost: true, seat: 0 };
    expect(
      createUndercoverPlayerActions(idleControls, failed('selectionFailed'), player, null).message,
    ).toBe('词语准备失败，等待房主处理');
    expect(
      createUndercoverPlayerActions(idleControls, failed('inventoryEmpty'), player, null).message,
    ).toBe('暂无可用词语，等待房主处理');
    expect(
      createUndercoverPlayerActions(idleControls, failed('inventoryExhausted'), player, null)
        .message,
    ).toBe('词库里的新词已用完，等待房主处理');
    expect(
      createUndercoverPlayerActions(idleControls, failed('inventoryExhausted'), host, null).message,
    ).toBe('词库里的新词已用完');
  });

  it('keeps the speaking order resident for everyone during ongoing', () => {
    const state = createOngoingState();
    expect(state.phase).toBe('ongoing');
    if (state.phase !== 'ongoing') throw new Error('Expected ongoing');
    const expected = `本轮从 ${state.round.speakingStartSeat + 1} 号起按座位顺序发言`;
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'u1', isHost: false, seat: 2 },
        null,
      ).message,
    ).toBe(expected);
    expect(
      createUndercoverPlayerActions(
        idleControls,
        state,
        { userId: 'host', isHost: true, seat: 0 },
        null,
      ).message,
    ).toBe(expected);
  });

  it('offers the review lookup to everyone in the room of a concluded round, the host included', () => {
    const ended = createEndedState();
    const review = reviewEntryFor(ended);
    const reviewButton = {
      key: 'review',
      label: '本局复盘',
      audience: 'anyone',
      testID: TESTIDS.roomReviewOpenButton,
      press: { kind: 'open' },
    };
    for (const viewer of [
      { userId: 'u1', isHost: false, seat: 2 },
      { userId: 'visitor', isHost: false, seat: null },
      { userId: 'host', isHost: true, seat: 0 },
    ]) {
      expect(createUndercoverPlayerActions(idleControls, ended, viewer, review)).toMatchObject({
        actions: [reviewButton],
      });
    }
  });

  it('fails fast when an ended round reaches the bottom panel without its review', () => {
    expect(() =>
      createUndercoverPlayerActions(
        idleControls,
        createEndedState(),
        { userId: 'u1', isHost: false, seat: 2 },
        null,
      ),
    ).toThrow('Review entry missing in a phase that shows the review');
  });
});
