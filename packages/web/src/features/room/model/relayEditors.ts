/** Live, shared ownership of a non-empty input. Never persist text or strokes. */
import { useEffect, useState } from 'react';

import { composeAbortSignals } from '@/utils/abortSignal';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

interface RelayScope {
  readonly roomId: string;
  readonly userId: string;
  readonly roundId: string;
  readonly stepIndex: number;
  readonly chainId: string;
  readonly seat: number;
}

function editorKey({ roomId, userId, roundId, stepIndex, chainId, seat }: RelayScope) {
  return `relay-editor:${JSON.stringify([roomId, userId, roundId, stepIndex, chainId, seat])}`;
}

function reportOwnershipError(error: unknown) {
  handleError(error, {
    label: '协调多页面收稿',
    logger: roomScreenLog,
    alertMessage: '无法协调收稿，请检查浏览器存储权限',
  });
}

interface ProbeBatch {
  readonly waiters: Set<(failure?: Error) => void>;
  cleanup: boolean;
}

// Once issued, a deletion precedes any newly queued editor open. Only the next
// deletion can certify that a later caller has waited for that editor too.
const nextProbes = new Map<string, ProbeBatch>();

async function drainProbes(name: string, batch: ProbeBatch) {
  const next: ProbeBatch = { waiters: new Set(), cleanup: false };
  nextProbes.set(name, next);
  let failure: Error | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('Relay editor probe failed'));
    });
  } catch (error) {
    failure =
      error instanceof Error || error instanceof DOMException
        ? error
        : new Error('Relay editor probe failed', { cause: error });
  }
  for (const finish of batch.waiters) finish(failure);
  if (next.cleanup || next.waiters.size) void drainProbes(name, next);
  else nextProbes.delete(name);
  if (failure && batch.cleanup) reportOwnershipError(failure);
}

function enqueueProbe(name: string, register: (batch: ProbeBatch) => void) {
  const queued = nextProbes.get(name);
  const batch: ProbeBatch = queued ?? { waiters: new Set(), cleanup: false };
  register(batch);
  if (!queued) void drainProbes(name, batch);
}

function waitForConnections(name: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    enqueueProbe(name, (batch) => {
      const cancel = () => {
        batch.waiters.delete(finish);
        reject(
          signal.reason instanceof Error || signal.reason instanceof DOMException
            ? signal.reason
            : new DOMException('Collection cancelled', 'AbortError'),
        );
      };
      const finish = (failure?: Error) => {
        signal.removeEventListener('abort', cancel);
        if (failure) reject(failure);
        else resolve();
      };
      batch.waiters.add(finish);
      signal.addEventListener('abort', cancel, { once: true });
    });
  });
}

async function holdEditor(name: string, signal: AbortSignal) {
  if (navigator.locks) {
    await navigator.locks.request(
      name,
      { mode: 'shared', signal },
      () =>
        new Promise<void>((resolve) => {
          if (signal.aborted) resolve();
          else signal.addEventListener('abort', () => resolve(), { once: true });
        }),
    );
    return;
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Relay editor connection failed'));
  });
  try {
    if (!signal.aborted) {
      await new Promise<void>((resolve, reject) => {
        db.onclose = () => reject(new Error('Relay editor connection unexpectedly closed'));
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
  } finally {
    db.close();
    // Another live editor can keep deletion pending. Never delay reporting a lost claim.
    enqueueProbe(name, (batch) => {
      batch.cleanup = true;
    });
  }
}

/** Never acquire the exclusive probe while holding a PNG preparation lock. */
export async function waitForRelayEditors(scope: RelayScope, signal: AbortSignal) {
  const name = editorKey(scope);
  if (navigator.locks) await navigator.locks.request(name, { signal }, () => undefined);
  else await waitForConnections(name, signal);
  signal.throwIfAborted();
}

/** A frozen editor stops mattering as soon as the authoritative task is no longer pending. */
export async function waitForPendingRelayTask(
  scope: RelayScope,
  session: { subscribe(listener: () => void): () => void },
  isPending: () => boolean,
  signal: AbortSignal,
): Promise<boolean> {
  const ready = await waitWhilePending(session, isPending, signal, async (probe) => {
    await waitForRelayEditors(scope, probe);
    return true;
  });
  return ready === true && !signal.aborted && isPending();
}

/** Invalidation cancels the queue, not work already granted by the browser. */
export async function waitWhilePending<T>(
  session: { subscribe(listener: () => void): () => void },
  isPending: () => boolean,
  signal: AbortSignal,
  wait: (signal: AbortSignal) => Promise<T>,
): Promise<T | undefined> {
  if (signal.aborted || !isPending()) return undefined;
  const obsolete = new AbortController();
  const probe = composeAbortSignals([signal, obsolete.signal]);
  const unsubscribe = session.subscribe(() => {
    if (!probe.signal.aborted && !isPending()) obsolete.abort();
  });
  try {
    return await wait(probe.signal);
  } catch (error) {
    if (probe.signal.aborted && error === probe.signal.reason) return undefined;
    throw error;
  } finally {
    unsubscribe();
    probe.dispose();
  }
}

export interface RelayEditorInputs<T> {
  get(seat: number): T | undefined;
  set(seat: number, value: T): void;
}

class RelayInputs<T> implements RelayEditorInputs<T> {
  readonly #values = new Map<number, T>();
  readonly #claims = new Map<number, AbortController>();
  readonly #scope: (seat: number, value: T) => RelayScope | null;

  constructor(scope: (seat: number, value: T) => RelayScope | null) {
    this.#scope = scope;
  }

  get(seat: number) {
    return this.#values.get(seat);
  }

  set(seat: number, value: T) {
    const scope = this.#scope(seat, value);
    if (!scope) {
      this.release(seat);
    } else if (!this.#claims.has(seat)) {
      const controller = new AbortController();
      this.#claims.set(seat, controller);
      void holdEditor(editorKey(scope), controller.signal).catch((error: unknown) => {
        if (this.#claims.get(seat) === controller) this.release(seat);
        if (error !== controller.signal.reason) reportOwnershipError(error);
      });
    }
    this.#values.set(seat, value);
  }

  releaseWhere(matches: (seat: number) => boolean) {
    for (const seat of this.#claims.keys()) if (matches(seat)) this.release(seat);
  }

  private release(seat: number) {
    this.#claims.get(seat)?.abort();
    this.#claims.delete(seat);
  }
}

/** The stage is keyed by user, round and step; changing the controlled seat keeps other claims. */
export function useRelayInputs<T>(
  scope: (seat: number, value: T) => RelayScope | null,
  isSubmitted: (seat: number) => boolean,
): RelayEditorInputs<T> {
  const [inputs] = useState(() => new RelayInputs(scope));
  useEffect(() => {
    inputs.releaseWhere(isSubmitted);
  }, [inputs, isSubmitted]);
  useEffect(
    () => () => {
      inputs.releaseWhere(() => true);
    },
    [inputs],
  );
  return inputs;
}
