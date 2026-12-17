/** Live, shared ownership of a non-empty input. Never persist text or strokes. */
import { useEffect, useState } from 'react';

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

// Without Web Locks, an open connection (not the existence of the empty database)
// keeps deleteDatabase pending. Destroying a page closes it even without unload.
function waitForConnections(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Relay editor probe failed'));
  });
}

async function holdEditor(name: string, signal: AbortSignal) {
  const released = new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  if (navigator.locks) {
    await navigator.locks.request(name, { mode: 'shared' }, () => released);
    return;
  }
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Relay editor connection failed'));
  });
  db.onclose = () => reportOwnershipError(new Error('Relay editor connection unexpectedly closed'));
  await released;
  db.close();
  await waitForConnections(name);
}

/** Never acquire the exclusive probe while holding a PNG preparation lock. */
export async function waitForRelayEditors(scope: RelayScope, signal: AbortSignal) {
  const name = editorKey(scope);
  if (navigator.locks) await navigator.locks.request(name, { signal }, () => undefined);
  else await waitForConnections(name);
  signal.throwIfAborted();
}

class RelayInputs<T> extends Map<number, T> {
  readonly #claims = new Map<number, AbortController>();
  readonly #scope: (seat: number, value: T) => RelayScope | null;

  constructor(scope: (seat: number, value: T) => RelayScope | null) {
    super();
    this.#scope = scope;
  }

  override set(seat: number, value: T) {
    const scope = this.#scope(seat, value);
    if (!scope) {
      this.release(seat);
    } else if (!this.#claims.has(seat)) {
      const controller = new AbortController();
      this.#claims.set(seat, controller);
      void holdEditor(editorKey(scope), controller.signal).catch(reportOwnershipError);
    }
    return super.set(seat, value);
  }

  release(seat: number) {
    this.#claims.get(seat)?.abort();
    this.#claims.delete(seat);
  }
}

/** The stage is keyed by user, round and step; changing the controlled seat keeps other claims. */
export function useRelayInputs<T>(
  scope: (seat: number, value: T) => RelayScope | null,
  isSubmitted: (seat: number) => boolean,
) {
  const [inputs] = useState(() => new RelayInputs(scope));
  useEffect(() => {
    for (const seat of inputs.keys()) if (isSubmitted(seat)) inputs.release(seat);
  }, [inputs, isSubmitted]);
  useEffect(
    () => () => {
      for (const seat of inputs.keys()) inputs.release(seat);
    },
    [inputs],
  );
  return inputs;
}
