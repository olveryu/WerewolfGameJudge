/**
 * createPictionaryRoomShellModel characterization (AU-01): the assembled
 * model is pinned field by field from a real engine lobby state, and a
 * finished round's bottom panel carries the shared review for every
 * viewer.
 */
import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryOccupiedSeatCount,
  isPictionaryRoomFull,
  pictionaryEngine,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  createViewProfilesCapability,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomShellModel } from '@/features/room/model/RoomShellModel';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { playPictionaryTestRound } from '@/test-utils/pictionaryState';
import { viewerFor } from '@/test-utils/roomViewer';

import {
  createPictionaryRoomShellModel,
  createPictionarySeatDataSource,
} from '../pictionaryRoomAdapter';

/** Mirrors the hook's capability assembly: shared setup capabilities + host-only takeover. */
function testCapabilities(input: {
  readonly state: PictionaryState;
  readonly isHost: boolean;
  readonly mySeat: number | null;
  readonly shareRoom: () => void;
}): RoomCapabilities {
  const isLobby = input.state.phase === 'lobby';
  return {
    ...createRoomSetupCapabilities({
      isSetup: isLobby,
      isHost: input.isHost,
      supportsBots: true,
      mySeat: input.mySeat,
      hasOccupiedSeats: getPictionaryOccupiedSeatCount(input.state) > 0,
      isRoomFull: isPictionaryRoomFull(input.state),
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: input.shareRoom,
    }),
    canViewProfiles: createViewProfilesCapability(isLobby, vi.fn()),
    canTakeOverBots: createBotTakeoverCapability(input.isHost, vi.fn()),
  };
}

function lobbyState(): PictionaryState {
  return pictionaryEngine.createInitialState(
    { ...DEFAULT_PICTIONARY_CONFIG, numberOfPlayers: 4 },
    { roomCode: '2468', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
}

const ENABLED_REVIEW: RoomReviewEntry = { isEnabled: true, onPress: () => {} };

/** The shell one viewer sees of a played round, with the review entry the room hook passes. */
function shellFor(
  state: PictionaryState,
  viewer: RoomViewer,
  review: RoomReviewEntry | null,
): RoomShellModel {
  return createPictionaryRoomShellModel({
    roomCode: state.roomCode,
    isSubmitting: false,
    pendingActionKey: null,
    capabilities: testCapabilities({
      state,
      isHost: viewer.isHost,
      mySeat: viewer.seat,
      shareRoom: vi.fn(),
    }),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    onTitleLongPress: vi.fn(),
    user: { id: viewer.userId, avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    state,
    viewer,
    seatSource: createPictionarySeatDataSource({
      state,
      revision: 1,
      myUserId: viewer.userId,
      controlledSeat: null,
    }),
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: null,
    seatConfirmation: null,
    profile: null,
    share: {
      isVisible: false,
      roomCode: state.roomCode,
      roomUrl: `https://example.test/${state.roomCode}`,
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    review,
    buildHostManagement: () => null,
    controlledSeat: null,
  });
}

describe('createPictionaryRoomShellModel', () => {
  it('assembles the shell from the hook projections', () => {
    const state = lobbyState();
    const seatSource = createPictionarySeatDataSource({
      state,
      revision: 1,
      myUserId: 'host',
      controlledSeat: null,
    });
    const share = {
      isVisible: false,
      roomCode: '2468',
      roomUrl: 'https://example.test/2468',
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
    const onBack = vi.fn();
    const onSeatPress = vi.fn();
    const capabilities = testCapabilities({
      state,
      isHost: true,
      mySeat: null,
      shareRoom: vi.fn(),
    });
    const model = createPictionaryRoomShellModel({
      roomCode: '2468',
      isSubmitting: false,
      pendingActionKey: null,
      capabilities,
      onBack,
      onTitlePress: vi.fn(),
      onTitleLongPress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection,
      state,
      viewer: { userId: 'host', isHost: true, seat: null },
      seatSource,
      seatsVisuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress: null,
      seatConfirmation: null,
      profile: null,
      share,
      review: null,
      buildHostManagement: () => null,
      controlledSeat: null,
    });
    expect(Object.keys(model).sort()).toEqual([
      'capabilities',
      'connection',
      'controlledSeat',
      'gameType',
      'header',
      'hostManagement',
      'isAudioPlaying',
      'isSubmitting',
      'pendingActionKey',
      'phase',
      'playerActions',
      'profile',
      'roomCode',
      'seatConfirmation',
      'seats',
      'share',
      'step',
      'viewer',
    ]);
    expect(model.isAudioPlaying).toBe(false);
    expect(model.roomCode).toBe('2468');
    expect(model.header.back).toEqual({ loading: false, disabled: false, onClick: onBack });
    expect(model.header.userAction?.packCount).toBeNull();
    expect(model.connection).toBe(connection);
    expect(model.seats).toEqual({
      source: seatSource,
      visuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress: null,
    });
    expect(model.playerActions).toEqual({
      message: null,
      progress: null,
      actions: [],
      group: null,
    });
    expect(model.share).toBe(share);
    // The shell phase anchor carries the PictionaryState phase verbatim.
    expect(model.phase).toBe('lobby');

    const endedModel = createPictionaryRoomShellModel({
      roomCode: '2468',
      isSubmitting: false,
      pendingActionKey: null,
      capabilities,
      onBack,
      onTitlePress: vi.fn(),
      onTitleLongPress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection,
      state: { ...state, phase: 'ended' },
      viewer: { userId: 'host', isHost: true, seat: null },
      seatSource,
      seatsVisuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress: null,
      seatConfirmation: null,
      profile: null,
      share,
      review: ENABLED_REVIEW,
      buildHostManagement: () => null,
      controlledSeat: null,
    });
    expect(endedModel.phase).toBe('ended');
  });

  it('offers every seat, spectator and the host of an ended round the review in the lookup bar', () => {
    const state = playPictionaryTestRound();
    for (const audience of ['seated', 'spectator'] as const) {
      const model = shellFor(state, viewerFor(audience, { hostUserId: 'host-1' }), ENABLED_REVIEW);
      expect(model.playerActions).toMatchObject({
        message: null,
        actions: [
          {
            key: 'review',
            label: '本局复盘',
            audience: 'anyone',
            category: 'resource',
            testID: 'room-review-open',
            state: { kind: 'ready' },
          },
        ],
      });
    }
    const hostModel = shellFor(state, viewerFor('host', { hostUserId: 'host-1' }), ENABLED_REVIEW);
    // The host reads the review from the lookup bar like every seat (design A23).
    expect(hostModel.playerActions).toMatchObject({
      actions: [{ key: 'review', standing: 'available', slot: { kind: 'review' } }],
    });
  });

  it('fails fast when a finished round reaches the bottom panel without its review entry', () => {
    expect(() =>
      shellFor(playPictionaryTestRound(), viewerFor('seated', { hostUserId: 'host-1' }), null),
    ).toThrow('Review entry missing in a phase that shows the review');
  });
});
