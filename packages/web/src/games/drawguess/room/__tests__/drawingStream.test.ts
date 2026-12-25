import {
  createDrawingDelta,
  decodeDrawingDelta,
  DRAWGUESS_STATE_CODEC,
  drawGuessEngine,
  type DrawGuessPublicCommand,
  type DrawGuessState,
  type DrawGuessView,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import {
  createDeltaFrame,
  createRevisionReceipt,
  createStateUpdateFrame,
  createSyncCurrentFrame,
  createSyncSnapshotFrame,
  parseClientFrame,
} from '@game-judge/game-engine/platform/realtime/protocol';

import { roomViewDecoder } from '@/platform/realtime/RoomLink';
import { playDrawGuessDrawing } from '@/test-utils/drawguessState';
import type { FakeWebSocket } from '@/test-utils/fakeWebSocket';
import { testIdentity } from '@/test-utils/linkSnapshot';
import { closeAllLinks, createGameLinkHarness, flush } from '@/test-utils/roomLink';

const initial = { ...playDrawGuessDrawing(), roomCode: '1234' };
const roomId = 'drawing-room';
const codec = roomViewDecoder(DRAWGUESS_STATE_CODEC, projectDrawGuessStateForUser, {
  decode: decodeDrawingDelta,
  watch: (view) => view.phase.kind === 'drawing',
});

function stroke(previous: DrawGuessState, revision: number) {
  const command: DrawGuessPublicCommand = {
    type: 'drawguess.stroke.add',
    turnIndex: previous.turnIndex,
    phaseRevision: previous.phaseRevision,
    stroke: {
      id: `s${revision}`,
      kind: 'brush',
      authorSeat: 0,
      points: [{ x: 0.4, y: 0.5 }],
      color: '#000000',
      width: 5,
    },
  };
  const decision = drawGuessEngine.decide(previous, command, {
    commandId: `stroke-${revision}`,
    randomSeed: 'test',
    actor: { kind: 'user', userId: previous.hostUserId },
    controlledSeat: null,
    nowMs: 10,
  });
  if (decision.kind !== 'commit') throw new Error(decision.reason);
  const state = decision.events.reduce(drawGuessEngine.evolve, previous);
  const delta = createDrawingDelta(previous, state, decision.events);
  if (!delta) throw new Error('Expected live stroke');
  const snapshot = createRoomSnapshot(state, revision);
  const update = createDeltaFrame(roomId, snapshot, null, delta);
  const receipt = createRevisionReceipt(roomId, {
    kind: 'committed',
    snapshot,
    outcome: { kind: 'success' },
    commandId: 'cmd-1',
  });
  return { state, snapshot, update, receipt, command };
}

const first = stroke(initial, 2);
const second = stroke(first.state, 3);
const third = stroke(second.state, 4);
const options = { label: '同步笔画', durable: false, controlledSeat: null };
function lastSync(socket: FakeWebSocket) {
  const request = parseClientFrame(socket.sentFrames.at(-1));
  if (request.type !== 'SYNC') throw new Error('Expected SYNC');
  return request;
}
async function open(userId = initial.hostUserId) {
  const harness = createGameLinkHarness<DrawGuessView, DrawGuessPublicCommand>(codec, userId);
  const { link, sockets } = harness;
  const connected = link.connect(
    testIdentity('drawguess', { roomId, hostUserId: initial.hostUserId, userId }),
    new AbortController().signal,
  );
  await flush();
  const socket = sockets.latest();
  socket.serverOpen();
  const sync = lastSync(socket);
  expect(sync.knownRevision).toBeNull();
  socket.serverSend(createSyncSnapshotFrame(sync.requestId, createRoomSnapshot(initial, 1)));
  await connected;
  socket.serverSend('pong');
  return { ...harness, socket };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  closeAllLinks();
  vi.useRealTimers();
});

it('applies each authority event once, even if its decision comes before or after the broadcast', async () => {
  const { link, socket, protocolErrors } = await open();
  const pending = link.dispatch(first.command, options);
  socket.serverSend(first.receipt);
  expect(link.getSnapshot().room?.revision).toBe(1);
  socket.serverSend(first.update);
  socket.serverSend(first.update);
  await vi.advanceTimersByTimeAsync(350);
  expect(socket.sentFrames).toHaveLength(2);
  expect(await pending).toMatchObject({
    kind: 'committed',
    snapshot: { revision: 2, state: { phase: { word: '大熊猫', strokes: [{ id: 's2' }] } } },
  });
  const later = link.dispatch(second.command, options);
  socket.serverSend(second.update);
  socket.serverSend(third.update);
  socket.serverSend({ ...second.receipt, commandId: 'cmd-2' });
  socket.serverSend(first.receipt);
  socket.serverSend(first.update);
  expect(await later).toMatchObject({ kind: 'committed', snapshot: { revision: 4 } });
  expect(link.getSnapshot().room?.state).toEqual(
    projectDrawGuessStateForUser(third.state, initial.hostUserId),
  );
  expect(protocolErrors).toEqual([]);
});

it('recovers a missing broadcast for an early receipt and never guesses the committed state', async () => {
  const { link, socket } = await open();
  const pending = link.dispatch(first.command, options);
  socket.serverSend(first.receipt);
  await vi.advanceTimersByTimeAsync(350);
  const gap = lastSync(socket);
  expect(gap.knownRevision).toBeNull();
  expect(link.getSnapshot().room?.revision).toBe(1);
  socket.serverSend(createSyncSnapshotFrame(gap.requestId, second.snapshot));
  expect(await pending).toMatchObject({ kind: 'committed', snapshot: { revision: 3 } });
  socket.serverSend(first.update);
  expect(link.getSnapshot().room?.state.phase).toMatchObject({
    strokes: [{ id: 's2' }, { id: 's3' }],
  });
});

it('coalesces gaps, catches up to changes during recovery and never uses a projected answer as a baseline', async () => {
  const { link, socket } = await open('u1');
  socket.serverSend(second.update);
  const gap = lastSync(socket);
  socket.serverSend(third.update);
  expect(lastSync(socket)).toEqual(gap);
  socket.serverSend(createSyncSnapshotFrame(gap.requestId, second.snapshot));
  expect(link.getSnapshot().status.kind).toBe('syncing');
  const followup = lastSync(socket);
  expect(followup.requestId).not.toBe(gap.requestId);
  socket.serverSend(createSyncSnapshotFrame(followup.requestId, third.snapshot));
  socket.serverSend(stroke(third.state, 5).update);
  expect(link.getSnapshot().room).toMatchObject({ revision: 5, state: { phase: { word: null } } });
  expect(JSON.stringify(link.getSnapshot().room)).not.toMatch(/大熊猫|pinyinInitials|revealOrder/);
  const next = { ...playDrawGuessDrawing(1), roomCode: '1234' };
  socket.serverSend(createStateUpdateFrame(createRoomSnapshot(next, 6), null));
  socket.serverSend(third.update);
  expect(link.getSnapshot().room?.state.phase).toMatchObject({ kind: 'drawing', strokes: [] });
  socket.serverSend({ ...first.update, baseRevision: 6, revision: 7 });
  expect(lastSync(socket).knownRevision).toBeNull();
  expect(link.getSnapshot().room?.state.turnIndex).toBe(1);
});

it('recovers a dropped last broadcast without another command, and does not interrupt a healthy drawing', async () => {
  const { link, socket } = await open('u1');
  await vi.advanceTimersByTimeAsync(5000);
  const probe = lastSync(socket);
  expect(probe.knownRevision).toBe(1);
  expect(link.getSnapshot().status.kind).toBe('live');
  socket.serverSend(createSyncSnapshotFrame(probe.requestId, first.snapshot));
  expect(link.getSnapshot().room?.revision).toBe(2);
  await vi.advanceTimersByTimeAsync(5000);
  const nextProbe = lastSync(socket);
  socket.serverSend(second.update);
  socket.serverSend(createSyncCurrentFrame(nextProbe.requestId, 2));
  expect(link.getSnapshot().status.kind).toBe('live');
  expect(link.getSnapshot().room?.revision).toBe(3);
});

it('requires a new full baseline on reconnect and resolves replay without reviving the old socket', async () => {
  const { link, socket, sockets } = await open();
  const stale = socket.onmessage;
  const pending = link.dispatch(first.command, options);
  socket.serverClose(1006);
  await vi.advanceTimersByTimeAsync(600);
  await flush();
  const next = sockets.latest();
  expect(next).not.toBe(socket);
  next.serverOpen();
  const sync = lastSync(next);
  expect(sync.knownRevision).toBeNull();
  stale?.({ data: JSON.stringify(first.update) });
  next.serverSend(first.update);
  expect(link.getSnapshot().room?.revision).toBe(1);
  next.serverSend(createSyncSnapshotFrame(sync.requestId, first.snapshot));
  await flush();
  expect(next.sentFrames.at(-1)).toMatchObject({ type: 'COMMAND', commandId: 'cmd-1' });
  next.serverSend(first.receipt);
  expect(await pending).toMatchObject({ kind: 'committed', snapshot: { revision: 2 } });
  expect(link.getSnapshot().room?.state.phase).toMatchObject({ strokes: [{ id: 's2' }] });
});

it('closes on a conflicting duplicate, even when neither version exposes an answer', async () => {
  const { socket, protocolErrors } = await open('u1');
  socket.serverSend(first.update);
  socket.serverSend({ ...first.update, delta: { ...first.update.delta, strokeCount: 9 } });
  expect(socket.closedWith?.code).toBe(1002);
  expect(protocolErrors).toHaveLength(1);
});
