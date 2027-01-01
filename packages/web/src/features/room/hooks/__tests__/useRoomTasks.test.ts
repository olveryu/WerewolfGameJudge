import { parseClientFrame } from '@game-judge/game-engine/platform/realtime/protocol';
import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';

import { isAnomaly, roomDiagnosticsPageSchema } from '@/features/admin/model/roomDiagnostics';
import { inspectRoomTasks } from '@/features/admin/model/roomTaskHistory';
import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';
import { testKeyGroup } from '@/test-utils/keyGroup';
import {
  closeAllLinks,
  createLinkHarness,
  flush,
  IDENTITY,
  snapshotAt,
} from '@/test-utils/roomLink';

import type { ReadyRoomSubmitOptions } from '../../controllers/useReadyRoomSession';
import { useRoomLinkSnapshot } from '../../controllers/useRoomLinkSnapshot';
import { type TaskOffer, taskSubmit, useRoomTasks } from '../useRoomTasks';

vi.mock(import('@/platform/diagnostics/roomEvents'), async (importOriginal) => ({
  ...(await importOriginal()),
  recordRoomEvent: vi.fn(),
}));
vi.mock('@/utils/alertPresets', () => ({ showNoticeToast: vi.fn() }));

const context = {
  roomCode: '1234',
  gameType: 'avalon',
  roomId: 'room-1',
  revision: 1,
  controlledSeat: null,
  viewer: { userId: 'private-viewer', seat: 0, isHost: true },
  commands: testKeyGroup(),
  connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
} as const;
const ballot: TaskOffer = {
  decision: 'private-decision',
  action: 'private-ballot',
  entry: 'zone',
  keys: ['private-key'],
  commands: ['vote'],
};
const advance: TaskOffer = {
  decision: 'private-decision',
  action: 'private-advance',
  host: true,
  entry: 'zone',
  keys: ['host'],
  commands: ['advance'],
};
const events = () => vi.mocked(recordRoomEvent).mock.calls.map(([, event]) => event);
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  closeAllLinks();
});

const roomId = 'a'.repeat(64);
async function renderConnectedTask() {
  const harness = createLinkHarness();
  await harness.goLive(5);
  const hook = renderHook(
    (decision: string) => {
      const snapshot = useRoomLinkSnapshot(harness.link);
      return useRoomTasks(
        {
          ...context,
          roomId,
          gameType: IDENTITY.room.gameType,
          viewer: { ...context.viewer, userId: IDENTITY.userId },
          revision: snapshot.room!.revision,
          connection: {
            ...context.connection,
            status: snapshot.status,
            pendingDurableCount: snapshot.pendingDurableCount,
          },
        },
        [{ ...ballot, decision }],
      )[0]!;
    },
    { initialProps: 'first' },
  );
  return { ...harness, ...hook };
}

function history() {
  const rows = events().flatMap((event) => {
    if (event.type !== 'room.action.blocked' && event.type !== 'room.action.ready') return [];
    const { type, ...facts } = event;
    return [{ event: type, ...facts, userId: IDENTITY.userId, roomId, time: 50 }];
  });
  const page = roomDiagnosticsPageSchema.parse({
    roomCode: context.roomCode,
    roomId,
    source: 'client',
    from: 0,
    to: 100,
    next: null,
    oldest: 50,
    status: 'ok',
    events: rows.toReversed(),
  });
  const empty = { status: 'ok' as const, readFrom: 0, hasMore: false, events: [] };
  return {
    anomalies: page.events.filter(isAnomaly),
    tasks: inspectRoomTasks(
      { client: { ...empty, events: page.events }, server: empty },
      IDENTITY.userId,
    ),
  };
}

it.each([false, true])(
  'pauses during same-socket foreground sync without an offline anomaly (change task: %s)',
  async (change) => {
    const { result, rerender, sockets, env } = await renderConnectedTask();
    const socket = sockets.latest();
    expect(result.current.canSelect).toBe(true);
    act(() => {
      env.set({ visible: false });
      env.set({ visible: true });
    });
    expect(result.current.canSelect).toBe(false);
    expect(history().tasks[0]?.suspect).toBe(false);
    expect(history().tasks[0]?.gate).toContain('正在同步房间');
    if (change) rerender('second');
    expect(result.current.canSelect).toBe(false);
    const sync = parseClientFrame(socket.sentFrames.at(-1));
    if (sync.type !== 'SYNC') throw new Error('Expected foreground SYNC');
    await act(async () => {
      socket.serverSend({
        type: 'SYNC_RESULT',
        requestId: sync.requestId,
        outcome: 'current',
        revision: 5,
      });
      await flush();
    });
    expect(sockets.latest()).toBe(socket);
    expect(result.current.canSelect).toBe(true);
    const { anomalies, tasks } = history();
    expect(anomalies).toHaveLength(0);
    expect(tasks).toHaveLength(change ? 2 : 1);
    expect(tasks.every((task) => !task.suspect && !task.anomaly)).toBe(true);
    expect(tasks.filter((task) => task.gate?.includes('随后恢复可操作'))).toHaveLength(1);
  },
);

it('reports an actual offline block, then separates reconnection and recovery from the historical anomaly', async () => {
  const { result, link, env, sockets } = await renderConnectedTask();
  const first = sockets.latest();
  act(() => env.set({ online: false }));
  expect(result.current.canSelect).toBe(false);
  expect(history().tasks[0]?.suspect).toBe(true);
  expect(history().tasks[0]?.gate).toContain('离线');
  await act(async () => {
    env.set({ online: true });
    if (link.getSnapshot().status.kind === 'waiting') link.retryNow();
    await flush();
  });
  const second = sockets.latest();
  expect(second).not.toBe(first);
  expect(result.current.canSelect).toBe(false);
  act(() => second.serverOpen());
  const sync = parseClientFrame(second.sentFrames.at(-1));
  if (sync.type !== 'SYNC') throw new Error('Expected reconnect SYNC');
  await act(async () => {
    second.serverSend({
      type: 'SYNC_RESULT',
      requestId: sync.requestId,
      outcome: 'snapshot',
      snapshot: snapshotAt(6),
    });
    await flush();
  });
  expect(result.current.canSelect).toBe(true);
  expect(history().anomalies).toMatchObject([{ reason: 'offline' }]);
  expect(history().tasks).toMatchObject([{ suspect: false, anomaly: true }]);
  expect(history().tasks[0]?.gate).toContain('随后恢复可操作');
});

it('keeps simultaneous host and player commands separate, dropping retired callbacks, not a restart', async () => {
  const dispatch = vi
    .fn<
      (
        _label: string,
        _command: { type: string },
        _options: ReadyRoomSubmitOptions,
      ) => Promise<boolean>
    >()
    .mockResolvedValue(true);
  const { result, rerender } = renderHook(
    (seat: number) => {
      const tasks = useRoomTasks({ ...context, viewer: { ...context.viewer, seat } }, [
        ballot,
        advance,
      ]);
      return taskSubmit(dispatch, tasks);
    },
    { initialProps: 0, wrapper: StrictMode },
  );
  const original = result.current;
  const ready = events().flatMap((event) =>
    event.type === 'room.action.ready' ? [event.taskId] : [],
  );
  expect(ready).toHaveLength(2);
  for (const type of ['vote', 'advance', 'restart'])
    await original(type, { type }, { actionKey: type });
  const options = dispatch.mock.calls.map(([, , option]) => option);
  expect(options[0]?.taskId).toBe(ready[0]);
  expect(options[1]?.taskId).toBe(ready[1]);
  expect(options[0]?.taskId).not.toBe(options[1]?.taskId);
  expect(options[2]).not.toHaveProperty('taskId');
  rerender(1);
  rerender(0);
  expect(await original('vote', { type: 'vote' }, { actionKey: 'vote' })).toBe(false);
  expect(dispatch).toHaveBeenCalledTimes(3);
});

it('does not announce ready until all overlapping holds clear, or repeat it for a rename or edited ballot', () => {
  const initialProps = {
    resume: true,
    reading: true,
    pending: 1,
    live: false,
    revision: 1,
    answered: false,
  };
  const { result, rerender } = renderHook(
    ({ resume, reading, pending, live, revision, answered }) =>
      useRoomTasks(
        {
          ...context,
          reading,
          revision,
          narration: { isResumeDue: resume, isAudioPlaying: false },
          connection: {
            ...context.connection,
            status: live ? { kind: 'live' } : { kind: 'idle' },
            pendingDurableCount: pending,
          },
        },
        [{ ...ballot, answered }],
      ),
    { initialProps },
  );
  const props = { ...initialProps, resume: false };
  rerender(props);
  rerender({ ...props, reading: false });
  rerender({ ...props, reading: false, pending: 0 });
  expect(result.current[0]?.canSelect).toBe(false);
  expect(events().filter((event) => event.type === 'room.action.ready')).toEqual([]);
  const live = { ...props, reading: false, pending: 0, live: true };
  rerender(live);
  rerender({ ...live, revision: 2 });
  rerender({ ...live, answered: true });
  expect(result.current[0]).toMatchObject({ ready: false, canSelect: true });
  expect(events().filter((event) => event.type === 'room.action.ready')).toHaveLength(1);
  expect(
    events()
      .filter((event) => event.type === 'room.interaction.checkpoint')
      .map((event) => event.stage),
  ).toEqual(['resume', 'reading']);
  expect(new Set(events().map((event) => 'taskId' in event && event.taskId)).size).toBe(1);
  expect(JSON.stringify(events())).not.toContain('private');
});
