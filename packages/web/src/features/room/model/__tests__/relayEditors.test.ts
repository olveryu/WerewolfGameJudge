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
  const open = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(stale).mockReturnValue({});
  const deleteDatabase = vi.fn(() => ({}));
  vi.stubGlobal('indexedDB', { open, deleteDatabase });
  const { result } = renderInputs();
  result.current.set(1, 'a');
  first.onsuccess!();
  await waitFor(() => expect(db.onclose).toBeTypeOf('function'));
  db.onclose!();
  await waitFor(() => expect(handleError).toHaveBeenCalledOnce());
  expect(deleteDatabase).toHaveBeenCalledWith(open.mock.calls[0]![0]);
  result.current.set(1, 'ab');
  result.current.set(1, '');
  result.current.set(1, 'new');
  stale.onerror!();
  await waitFor(() => expect(handleError).toHaveBeenCalledTimes(2));
  result.current.set(1, 'newer');
  expect(open).toHaveBeenCalledTimes(3);
});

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
