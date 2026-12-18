import { renderHook, waitFor } from '@testing-library/react';

import { handleError } from '@/utils/errorPipeline';

import { useRelayInputs, waitForRelayEditors } from '../relayEditors';

vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

const scope = { roomId: 'r', userId: 'u', roundId: 'a', stepIndex: 1, chainId: 'c', seat: 1 };

function renderInputs() {
  return renderHook(() =>
    useRelayInputs<string>(
      (_, text) => (text ? scope : null),
      () => false,
    ),
  );
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('reacquires a failed claim on the next edit and releases the replacement on unmount', async () => {
  const request = vi
    .fn<(_name: string, options: { signal: AbortSignal }) => Promise<void>>()
    .mockRejectedValueOnce(new Error('lock denied'));
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  const { result, unmount } = renderInputs();
  result.current.set(1, 'a');
  await waitFor(() => expect(handleError).toHaveBeenCalledOnce());
  result.current.set(1, 'ab');
  result.current.set(1, 'abc');
  expect(request).toHaveBeenCalledTimes(2);
  const { signal } = request.mock.calls[1]![1];
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
});

it('reopens after unexpected close and ignores a late failure from a cleared claim', async () => {
  const db = { onclose: null as (() => void) | null, close: vi.fn() };
  const first = { onsuccess: null as (() => void) | null, result: db };
  const stale = { onerror: null as (() => void) | null, error: new Error('open failed') };
  const replacement = { ...first, result: { ...db, close: vi.fn() } };
  const open = vi
    .fn()
    .mockReturnValueOnce(first)
    .mockReturnValueOnce(stale)
    .mockReturnValueOnce(replacement);
  const cleanup = { onsuccess: null as (() => void) | null };
  const deleteDatabase = vi.fn(() => cleanup);
  vi.stubGlobal('indexedDB', { open, deleteDatabase });
  const { result } = renderInputs();
  result.current.set(1, 'a');
  first.onsuccess!();
  await waitFor(() => expect(db.onclose).toBeTypeOf('function'));
  db.onclose!();
  await waitFor(() => expect(handleError).toHaveBeenCalledOnce());
  expect(deleteDatabase).toHaveBeenCalledWith(open.mock.calls[0]![0]);
  cleanup.onsuccess!();
  result.current.set(1, 'ab');
  result.current.set(1, '');
  result.current.set(1, 'new');
  expect(open).toHaveBeenCalledTimes(2);
  stale.onerror!();
  await waitFor(() => expect(handleError).toHaveBeenCalledTimes(2));
  result.current.set(1, 'newer');
  expect(open).toHaveBeenCalledTimes(3);
  replacement.onsuccess!();
  await waitFor(() => expect(replacement.result.onclose).toBeTypeOf('function'));
  result.current.set(1, '');
  expect(replacement.result.close).toHaveBeenCalledOnce();
  cleanup.onsuccess!();
});

it.each([true, false])(
  'coalesces blocked opens and closes only after the last holder (keep: %s)',
  async (keep) => {
    const db = { close: vi.fn(), onclose: null as (() => void) | null };
    const request = { result: db, onsuccess: null as (() => void) | null };
    const cleanup = { onsuccess: null as (() => void) | null };
    const open = vi.fn(() => request);
    vi.stubGlobal('indexedDB', { open, deleteDatabase: () => cleanup });
    const first = renderInputs();
    const second = renderInputs();
    for (let i = 0; i < 100; i++) {
      first.result.current.set(1, 'edit');
      first.result.current.set(1, '');
    }
    if (keep) {
      first.result.current.set(1, 'a');
      second.result.current.set(1, 'b');
    }
    expect(open).toHaveBeenCalledOnce();
    request.onsuccess!();
    if (keep) {
      await waitFor(() => expect(db.onclose).toBeTypeOf('function'));
      first.unmount();
      expect(db.close).not.toHaveBeenCalled();
      second.unmount();
    }
    await waitFor(() => expect(db.close).toHaveBeenCalledOnce());
    cleanup.onsuccess!();
  },
);

it('cancels a blocked fallback probe before the other editor releases its connection', async () => {
  const controller = new AbortController();
  const probe = { onsuccess: null as (() => void) | null };
  vi.stubGlobal('indexedDB', { deleteDatabase: () => probe });
  const submit = vi.fn();
  const waiting = waitForRelayEditors(scope, controller.signal).then(submit);
  controller.abort();
  await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  probe.onsuccess!();
  await Promise.resolve();
  expect(submit).not.toHaveBeenCalled();
});

function fallbackRequests() {
  const requests: { onsuccess: () => void; onerror: () => void; error: Error }[] = [];
  vi.stubGlobal('indexedDB', {
    deleteDatabase: () => {
      const request = { onsuccess: vi.fn(), onerror: vi.fn(), error: new Error('storage failure') };
      requests.push(request);
      return request;
    },
  });
  return requests;
}

it('coalesces only future probes and drops cancelled demand without a trailing delete', async () => {
  const requests = fallbackRequests();
  for (let i = 0; i < 5; i++) {
    const controller = new AbortController();
    const waiting = waitForRelayEditors(scope, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toBe(controller.signal.reason);
  }
  expect(requests).toHaveLength(1);
  const ready = vi.fn();
  const next = Promise.all(
    [1, 2].map(() => waitForRelayEditors(scope, new AbortController().signal).then(ready)),
  );
  requests[0]!.onsuccess();
  await Promise.resolve();
  expect(requests).toHaveLength(2);
  expect(ready).not.toHaveBeenCalled();
  const cancelled = new AbortController();
  const late = waitForRelayEditors(scope, cancelled.signal);
  cancelled.abort();
  await expect(late).rejects.toBe(cancelled.signal.reason);
  requests[1]!.onsuccess();
  await next;
  expect(ready).toHaveBeenCalledTimes(2);
  expect(requests).toHaveLength(2);
});

it('isolates keys and reports errors only to the issued batch before probing again', async () => {
  const requests = fallbackRequests();
  const probe = (seat: number) =>
    waitForRelayEditors({ ...scope, seat }, new AbortController().signal);
  const first = probe(1);
  const next = probe(1);
  const other = probe(2);
  expect(requests).toHaveLength(2);
  requests[1]!.onsuccess();
  await other;
  requests[0]!.onerror();
  await expect(first).rejects.toBe(requests[0]!.error);
  expect(requests).toHaveLength(3);
  requests[2]!.onsuccess();
  await next;
  expect(handleError).not.toHaveBeenCalled();
});
