import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';

import {
  type RelayCollection,
  type RelayCollectionState,
  type RelayCollectionStatus,
  startRelayCollection,
} from '../relayCollection';

function fixture(pendingDurableCount = 0) {
  const identity = testIdentity('relay');
  const seats = [
    { seat: 0, controlledSeat: null, chainId: 'first' },
    { seat: 1, controlledSeat: 1, chainId: 'second' },
  ];
  const state: RelayCollectionState = {
    gameType: 'relay',
    roomCode: identity.room.roomCode,
    hostUserId: identity.userId,
    phase: 'settling',
    phaseRevision: 3,
    roundId: 'round',
    stepIndex: 0,
    chains: seats.map(({ chainId }) => ({ id: chainId, entries: [] })),
  };
  const initial = readyLinkSnapshot(identity, createRoomSnapshot(state, 1), {
    pendingDurableCount,
  });
  const link = createFakeRoomLink(initial);
  const deliver = vi
    .fn<RelayCollection<RelayCollectionState>['deliver']>()
    .mockResolvedValue(undefined);
  const report = vi.fn();
  const statuses: RelayCollectionStatus[] = [];
  const start = () =>
    startRelayCollection(
      link,
      initial,
      {
        select: () => seats,
        async schedule(tasks, submit) {
          await Promise.all(tasks.map(submit));
        },
        deliver,
        report,
        retry: { isRetryable: (error) => error instanceof TypeError, delay: () => 1000 },
      },
      (status) => statuses.push(status),
    );
  const record = (seat: number, authorSeat = seat) =>
    link.publishRoom(
      createRoomSnapshot(
        {
          ...state,
          chains: state.chains.map((chain, index) =>
            index === seat ? { ...chain, entries: [{ authorSeat }] } : chain,
          ),
        },
        (link.getSnapshot().room?.revision ?? 0) + 1,
      ),
    );
  return { initial, link, deliver, report, statuses, start, record };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('gates on both live link and durable drain, and cannot retry over an in-flight seat', async () => {
  const f = fixture(1);
  let release!: () => void;
  f.deliver.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  const owner = f.start();
  f.link.publish({
    ...f.initial,
    pendingDurableCount: 0,
    status: { kind: 'waiting', cause: 'offline', attempt: 1, nextRetryAtMs: null },
  });
  expect(f.deliver).not.toHaveBeenCalled();
  f.link.publish({ ...f.initial, pendingDurableCount: 0 });
  owner.retry();
  f.link.publish(f.initial);
  f.link.publish({ ...f.initial, pendingDurableCount: 0 });
  expect(f.deliver).toHaveBeenCalledTimes(2);
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.statuses.at(-1)).toBe('waiting');
  owner.dispose();
});

it('cancels only probes, drains real deliveries and retains both failure owners until matched', async () => {
  const f = fixture();
  const terminal = new Error('rejected');
  const network = new TypeError('offline');
  let reject!: (error: Error) => void;
  f.deliver.mockRejectedValueOnce(terminal).mockImplementationOnce(
    () =>
      new Promise<void>((_, fail) => {
        reject = fail;
      }),
  );
  const owner = f.start();
  await vi.advanceTimersByTimeAsync(0);
  const sibling = f.deliver.mock.calls[1]![0];
  expect(sibling.probeSignal.aborted).toBe(true);
  expect(sibling.signal.aborted).toBe(false);
  expect(f.report).not.toHaveBeenCalled();
  reject(network);
  await vi.advanceTimersByTimeAsync(0);
  expect(f.report).toHaveBeenCalledExactlyOnceWith([terminal], [network]);
  f.record(0, 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.deliver).toHaveBeenCalledTimes(2);
  f.record(0);
  expect(f.statuses.at(-1)).toBe('retrying');
  await vi.advanceTimersByTimeAsync(999);
  expect(f.deliver).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(f.deliver.mock.calls.map(([task]) => task.scope.seat)).toEqual([0, 1, 1]);
  owner.dispose();
});

it.each(['epoch', 'instance', 'user', 'step', 'dispose'])(
  'ignores late failures after %s invalidation',
  async (change) => {
    const f = fixture();
    f.deliver.mockRejectedValueOnce(new Error('late'));
    const owner = f.start();
    const { identity, room } = f.initial;
    switch (change) {
      case 'epoch':
        f.link.publish({ ...f.initial, epoch: 2 });
        break;
      case 'instance':
        f.link.publish({
          ...f.initial,
          identity: { ...identity, room: { ...identity.room, roomId: 'other' } },
        });
        break;
      case 'user':
        f.link.publish({ ...f.initial, identity: { ...identity, userId: 'other' } });
        break;
      case 'step':
        f.link.publishRoom(createRoomSnapshot({ ...room.state, stepIndex: 1 }, 2));
        break;
      case 'dispose':
        owner.dispose();
        break;
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(f.deliver.mock.calls[0]![0].current()).toBeNull();
    expect(f.report).not.toHaveBeenCalled();
    expect(f.statuses).toEqual(['submitting']);
    owner.dispose();
  },
);

it('clears a scheduled retry and ignores further wakeups on disposal', async () => {
  const f = fixture();
  f.deliver.mockRejectedValueOnce(new TypeError('offline'));
  const owner = f.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.statuses.at(-1)).toBe('retrying');
  owner.dispose();
  f.link.publish(f.initial);
  await vi.advanceTimersByTimeAsync(1000);
  expect(f.deliver).toHaveBeenCalledTimes(2);
});
