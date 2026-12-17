/** One collection lifetime, bound to a room instance, link epoch and relay step. */
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { ReadyLinkSnapshot, RoomLink } from '@/platform/realtime/types';
import { composeAbortSignals } from '@/utils/abortSignal';

export interface RelayCollectionState extends BaseGameState<string> {
  readonly phase: string;
  readonly phaseRevision: number;
  readonly roundId: string | null;
  readonly stepIndex: number;
  readonly chains: readonly {
    readonly id: string;
    readonly entries: readonly { readonly authorSeat: number }[];
  }[];
}

export type RelayCollectionStatus = 'idle' | 'submitting' | 'retrying' | 'waiting' | 'failed';

export interface RelaySeat {
  readonly seat: number;
  readonly controlledSeat: number | null;
  readonly chainId: string;
}

export interface RelayDelivery<S extends RelayCollectionState> {
  readonly scope: RelaySeat & {
    readonly roomId: string;
    readonly userId: string;
    readonly roundId: string;
    readonly stepIndex: number;
  };
  readonly signal: AbortSignal;
  readonly probeSignal: AbortSignal;
  readonly current: () => ReadyLinkSnapshot<S> | null;
  readonly subscribe: (listener: () => void) => () => void;
  /** A verified out-of-band receipt can precede the link's snapshot. */
  readonly confirm: (state: S) => boolean;
}

export class RelayLinkCancelledError extends Error {}

interface Failure {
  readonly seat: RelaySeat;
  readonly error: unknown;
  readonly retryable: boolean;
}

export interface RelayCollection<S extends RelayCollectionState> {
  select(state: S, userId: string): readonly RelaySeat[];
  schedule(
    seats: readonly RelaySeat[],
    submit: (seat: RelaySeat) => Promise<boolean>,
  ): Promise<void>;
  deliver(task: RelayDelivery<S>): Promise<void>;
  report(terminal: readonly unknown[], retryable: readonly unknown[]): void;
  readonly retry?: {
    isRetryable(error: unknown): boolean;
    delay(attempt: number): number;
  };
}

export function relayCollectionKey(state: RelayCollectionState) {
  return state.phase === 'settling'
    ? `${state.roomCode}:${state.roundId}:${state.stepIndex}:${state.phaseRevision}`
    : null;
}

// Only confirmed task identities survive a remount on the same link. Never store a snapshot.
interface Confirmations {
  readonly key: string;
  readonly tasks: Set<string>;
  readonly listeners: Set<() => void>;
}
const confirmations = new WeakMap<object, Confirmations>();

function taskId({ chainId, seat, controlledSeat }: RelaySeat) {
  return JSON.stringify([chainId, seat, controlledSeat]);
}

export function startRelayCollection<S extends RelayCollectionState>(
  session: Pick<RoomLink<S, object>, 'getSnapshot' | 'subscribe'>,
  initial: ReadyLinkSnapshot<S>,
  collection: RelayCollection<S>,
  setStatus: (status: RelayCollectionStatus) => void,
) {
  const { userId, room } = initial.identity;
  const { roundId, stepIndex } = initial.room.state;
  const key = relayCollectionKey(initial.room.state);
  if (roundId === null || key === null)
    throw new Error('Relay collection requires a settling round');
  const scope = { roomId: room.roomId, userId, roundId, stepIndex };
  const seats = collection.select(initial.room.state, userId);
  const identity = JSON.stringify([initial.epoch, room.roomId, userId, key]);
  const prior = confirmations.get(session);
  const confirmed: Confirmations =
    prior?.key === identity
      ? prior
      : {
          key: identity,
          tasks: new Set(),
          listeners: new Set(),
        };
  confirmations.set(session, confirmed);
  function subscribe(listener: () => void) {
    const detach = session.subscribe(listener);
    confirmed.listeners.add(listener);
    return () => {
      confirmed.listeners.delete(listener);
      detach();
    };
  }

  function confirm(state: S) {
    // A disposed sender may still acknowledge the same mounted task, but never a new lifetime.
    const link = session.getSnapshot();
    if (
      confirmations.get(session) !== confirmed ||
      link.phase !== 'ready' ||
      link.epoch !== initial.epoch ||
      link.identity.userId !== userId ||
      link.identity.room.roomId !== room.roomId ||
      relayCollectionKey(link.room.state) !== key
    )
      return false;
    if (
      state.roomCode !== room.roomCode ||
      state.hostUserId !== room.hostUserId ||
      state.gameType !== room.gameType ||
      state.roundId !== roundId ||
      state.stepIndex !== stepIndex
    )
      throw new Error('Relay receipt does not match the active collection');
    const owners = new Set(collection.select(state, userId).map(taskId));
    const entries = seats.filter((task) => {
      const entry = state.chains.find((chain) => chain.id === task.chainId)?.entries[stepIndex];
      if (!owners.has(taskId(task)) || (entry && entry.authorSeat !== task.seat))
        throw new Error('Relay receipt changed task ownership');
      return entry !== undefined;
    });
    const count = confirmed.tasks.size;
    for (const seat of entries) confirmed.tasks.add(taskId(seat));
    if (confirmed.tasks.size !== count) for (const listener of confirmed.listeners) listener();
    return true;
  }
  let selectedState = initial.room.state;
  let selected = seats;
  const controller = new AbortController();
  const { signal } = controller;
  let running = false;
  let failures: Failure[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryCount = 0;

  function current() {
    const link = session.getSnapshot();
    return !signal.aborted &&
      link.phase === 'ready' &&
      link.epoch === initial.epoch &&
      link.identity.room.roomId === room.roomId &&
      link.identity.userId === userId &&
      link.room.state.roundId === roundId
      ? link
      : null;
  }

  function recorded(seat: RelaySeat) {
    if (confirmed.tasks.has(taskId(seat))) return true;
    const chain = current()?.room.state.chains.find((item) => item.id === seat.chainId);
    return chain?.entries[stepIndex]?.authorSeat === seat.seat;
  }

  function pending(seat: RelaySeat) {
    const link = current();
    if (!link || relayCollectionKey(link.room.state) !== key || recorded(seat)) return null;
    if (selectedState !== link.room.state) {
      selectedState = link.room.state;
      selected = collection.select(selectedState, userId);
    }
    return selected.some(
      (item) =>
        item.seat === seat.seat &&
        item.chainId === seat.chainId &&
        item.controlledSeat === seat.controlledSeat,
    )
      ? link
      : null;
  }

  function scheduleRetry() {
    if (!collection.retry) throw new Error('Missing relay retry policy');
    setStatus('retrying');
    timer = setTimeout(() => {
      timer = undefined;
      void run();
    }, collection.retry.delay(retryCount++));
  }

  async function run() {
    const link = current();
    if (!link || running || failures.some((failure) => !failure.retryable)) return;
    clearTimeout(timer);
    timer = undefined;
    if (seats.every(recorded)) {
      setStatus('waiting');
      return;
    }
    if (relayCollectionKey(link.room.state) !== key) return;
    if (link.status.kind !== 'live' || link.pendingDurableCount > 0) {
      setStatus('retrying');
      return;
    }
    running = true;
    setStatus(retryCount === 0 ? 'submitting' : 'retrying');
    const failed = new AbortController();
    const probes = composeAbortSignals([signal, failed.signal]);
    const batch: Failure[] = [];
    let cancelled = false;
    try {
      await collection.schedule(
        seats.filter((seat) => pending(seat)),
        async (seat) => {
          if (!pending(seat)) return recorded(seat);
          try {
            await collection.deliver({
              scope: {
                ...scope,
                chainId: seat.chainId,
                seat: seat.seat,
                controlledSeat: seat.controlledSeat,
              },
              signal,
              probeSignal: probes.signal,
              current: () => pending(seat),
              subscribe,
              confirm,
            });
            return true;
          } catch (error) {
            if (recorded(seat)) return true;
            if (!pending(seat)) return false;
            if (error instanceof RelayLinkCancelledError) cancelled = true;
            else
              batch.push({ seat, error, retryable: collection.retry?.isRetryable(error) ?? false });
            // Cancel only sibling probes. The scheduler still drains every actual delivery.
            failed.abort();
            return false;
          }
        },
      );
    } finally {
      probes.dispose();
      running = false;
    }
    const latest = current();
    if (!latest) return;
    if (seats.every(recorded)) {
      setStatus('waiting');
      return;
    }
    if (relayCollectionKey(latest.room.state) !== key) return;
    failures = batch.filter(({ seat }) => !recorded(seat));
    if (!failures.length) {
      // A sibling entry can arrive after cancellation but before the batch drains.
      if (cancelled) return;
      if (batch.length) void run();
      else setStatus('waiting');
      return;
    }
    const terminal = failures.filter((failure) => !failure.retryable).map(({ error }) => error);
    const retryable = failures.filter((failure) => failure.retryable).map(({ error }) => error);
    if (terminal.length) setStatus('failed');
    else scheduleRetry();
    collection.report(terminal, retryable);
  }

  let previous = initial;
  const unsubscribe = subscribe(() => {
    const link = current();
    if (!link) return;
    const recovered =
      link.status.kind === 'live' &&
      (previous.status.kind !== 'live' ||
        (previous.pendingDurableCount > 0 && link.pendingDurableCount === 0));
    previous = link;
    if (running) return;
    const blocked = failures.some((failure) => !failure.retryable);
    failures = failures.filter(({ seat }) => !recorded(seat));
    if (failures.some((failure) => !failure.retryable)) return;
    if (blocked && failures.length) scheduleRetry();
    else if (blocked || recovered || seats.every(recorded)) void run();
  });
  void run();
  return {
    retry() {
      if (running || signal.aborted) return;
      failures = [];
      retryCount = 0;
      void run();
    },
    dispose() {
      unsubscribe();
      clearTimeout(timer);
      controller.abort();
    },
  };
}
