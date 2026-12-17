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
async function waitForConnections(name: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  let cancel: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('Relay editor probe failed'));
      // The browser cannot cancel deleteDatabase; detach the waiting collection instead.
      if (signal) {
        cancel = () => reject(new DOMException('Collection cancelled', 'AbortError'));
        signal.addEventListener('abort', cancel, { once: true });
      }
    });
  } finally {
    if (cancel) signal?.removeEventListener('abort', cancel);
  }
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
  if (!signal.aborted) {
    await new Promise<void>((resolve, reject) => {
      db.onclose = () => reject(new Error('Relay editor connection unexpectedly closed'));
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }
  db.close();
  await waitForConnections(name);
}

/** Never acquire the exclusive probe while holding a PNG preparation lock. */
export async function waitForRelayEditors(scope: RelayScope, signal: AbortSignal) {
  const name = editorKey(scope);
  if (navigator.locks) await navigator.locks.request(name, { signal }, () => undefined);
  else await waitForConnections(name, signal);
  signal.throwIfAborted();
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
