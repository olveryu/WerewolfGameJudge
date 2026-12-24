/**
 * A host re-entering an Avalon night (reload or reconnect) sees the shared "game resumed"
 * dialog even when no narration is pending; music starts only from that gesture.
 */
import {
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  type AvalonView,
  DEFAULT_AVALON_CONFIG,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { fireEvent, render, waitFor } from '@testing-library/react';

import type { RoomRecord } from '@/features/room/model/RoomDirectory';
import { createFakeRoomLink, readyLinkSnapshot } from '@/test-utils/linkSnapshot';
import { successfulRoomCommand } from '@/test-utils/roomCommand';

import {
  avalonRoomScreenElement,
  AvalonRoomTestProviders,
  createSilentAudio,
} from './harness/avalonRoomScreenHarness';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'host', avatarUrl: null, equippedEffect: null },
    loading: false,
  }),
}));

vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));

vi.mock('@/features/room/services/recentRooms', () => ({
  addRecentRoom: vi.fn(),
}));

const NOW = 1_800_000_000_000;
const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

const ROOM: RoomRecord<'avalon'> = {
  roomCode: '1234',
  roomId: 'room-1234',
  gameType: 'avalon',
  hostUserId: 'host',
  createdAt: new Date(NOW),
};

/** Real engine drive into the first night with its opening narration already acknowledged. */
function quietFirstNight(): AvalonState {
  let commandNumber = 0;
  let state = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: ROOM.roomCode, hostUserId: 'host', nowMs: NOW, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    commandNumber += 1;
    const decision = avalonEngine.decide(state, command, {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: NOW,
      commandId: `command:${commandNumber}`,
      randomSeed: `seed:${commandNumber}`,
    });
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 5; seat += 1)
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(seat));
  send({ type: 'avalon.game.begin', gameSequence: 1 });
  send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
  if (state.phase.kind !== 'night' || state.isAudioPlaying) {
    throw new Error(`expected a quiet night, got ${state.phase.kind}`);
  }
  return state;
}

describe('Avalon host night re-entry', () => {
  it('asks the host to continue and starts music only from that gesture', async () => {
    const state = projectAvalonStateForUser(quietFirstNight(), 'host');
    const session = createFakeRoomLink<AvalonView, AvalonPublicCommand>(
      readyLinkSnapshot({ room: ROOM, userId: 'host' }, createRoomSnapshot(state, 1)),
      async () => successfulRoomCommand(state),
    );
    const audio = createSilentAudio();
    const view = render(avalonRoomScreenElement(ROOM, session, audio), {
      wrapper: AvalonRoomTestProviders,
    });

    expect(await view.findByRole('alertdialog', { name: '游戏已恢复' })).toBeVisible();
    expect(audio.isBgmPlaying()).toBe(false);

    fireEvent.click(view.getByRole('button', { name: '继续游戏' }));

    await waitFor(() => expect(audio.isBgmPlaying()).toBe(true));
    await waitFor(() => {
      expect(view.queryByRole('alertdialog', { name: '游戏已恢复' })).not.toBeInTheDocument();
    });
    expect(session.dispatch).not.toHaveBeenCalled();
  });
});
