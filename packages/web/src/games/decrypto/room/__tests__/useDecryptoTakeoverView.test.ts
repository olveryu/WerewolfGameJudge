import { act, renderHook, waitFor } from '@testing-library/react';

import { readDecryptoTakeoverView } from '@/games/decrypto/services/decryptoTakeoverView';
import {
  buildDecryptoRoundCompleteTestGame,
  buildDecryptoTestLobby,
  prepareDecryptoTestGame,
  startDecryptoTestGame,
  toDecryptoTestView,
} from '@/test-utils/decryptoState';
import { handleError } from '@/utils/errorPipeline';

import { useDecryptoTakeoverView } from '../hooks/useDecryptoTakeoverView';

vi.mock('@/games/decrypto/services/decryptoTakeoverView', () => ({
  readDecryptoTakeoverView: vi.fn(),
}));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

function deferredView() {
  type View = Awaited<ReturnType<typeof readDecryptoTakeoverView>>;
  let resolve: ((view: View) => void) | undefined;
  const promise = new Promise<View>((complete) => {
    resolve = complete;
  });
  return {
    promise,
    resolve: (view: View) => {
      if (resolve === undefined) throw new Error('Missing deferred resolver');
      resolve(view);
    },
  };
}

it('aborts the old seat request and never renders its late private response', async () => {
  const state = toDecryptoTestView(
    prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
  );
  const first = deferredView();
  const second = deferredView();
  vi.mocked(readDecryptoTakeoverView)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const { result, rerender } = renderHook<
    ReturnType<typeof useDecryptoTakeoverView>,
    number | null
  >(
    (controlledSeat: number | null) =>
      useDecryptoTakeoverView({ state, revision: 1, roomCode: '1234', controlledSeat }),
    { initialProps: 2 },
  );
  const firstSignal = vi.mocked(readDecryptoTakeoverView).mock.calls[0]?.[2];
  rerender(3);
  expect(firstSignal?.aborted).toBe(true);
  await act(async () => second.resolve({ seat: 3, state }));
  expect(result.current.view).toBe(state);
  await act(async () => first.resolve({ seat: 2, state }));
  expect(result.current.view).toBe(state);
  rerender(null);
  expect(result.current.view).toBeNull();
  expect(result.current.isLoading).toBe(false);
});

it('keeps the same seat’s last view while refreshing and swaps in the matching authoritative state', async () => {
  const state = toDecryptoTestView(
    prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
  );
  const next = { ...state, phaseRevision: state.phaseRevision + 1 };
  const refreshed = deferredView();
  vi.mocked(readDecryptoTakeoverView)
    .mockResolvedValueOnce({ seat: 2, state })
    .mockReturnValueOnce(refreshed.promise);
  const { result, rerender } = renderHook(
    ({ revision, currentState }) =>
      useDecryptoTakeoverView({
        state: currentState,
        revision,
        roomCode: '1234',
        controlledSeat: 2,
      }),
    { initialProps: { revision: 1, currentState: state } },
  );
  await waitFor(() => expect(result.current.view).toBe(state));
  expect(result.current.isLoading).toBe(false);
  rerender({ revision: 2, currentState: next });
  expect(result.current.view).toBe(state);
  expect(result.current.isLoading).toBe(true);
  expect(result.current.isMissing).toBe(false);
  await act(async () => refreshed.resolve({ seat: 2, state: next }));
  expect(result.current.view).toBe(next);
  expect(result.current.isLoading).toBe(false);
});

it('drops the seat’s last view once the public state has moved to another step', async () => {
  const lobby = prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby()));
  const state = toDecryptoTestView(lobby);
  const later = toDecryptoTestView(buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby()));
  vi.mocked(readDecryptoTakeoverView)
    .mockResolvedValueOnce({ seat: 2, state })
    .mockReturnValueOnce(new Promise(() => undefined));
  const { result, rerender } = renderHook(
    ({ revision, currentState }) =>
      useDecryptoTakeoverView({
        state: currentState,
        revision,
        roomCode: '1234',
        controlledSeat: 2,
      }),
    { initialProps: { revision: 1, currentState: state } },
  );
  await waitFor(() => expect(result.current.view).toBe(state));
  rerender({ revision: 2, currentState: { ...later, gameSequence: state.gameSequence } });
  expect(result.current.view).toBeNull();
  expect(result.current.isLoading).toBe(true);
  expect(result.current.isMissing).toBe(true);
});

it('never stands an older view in for a public step such as the round result', async () => {
  const result = toDecryptoTestView(buildDecryptoRoundCompleteTestGame(buildDecryptoTestLobby()));
  const next = { ...result, phaseRevision: result.phaseRevision + 1 };
  vi.mocked(readDecryptoTakeoverView)
    .mockResolvedValueOnce({ seat: 2, state: result })
    .mockReturnValueOnce(new Promise(() => undefined));
  const hook = renderHook(
    ({ revision, currentState }) =>
      useDecryptoTakeoverView({
        state: currentState,
        revision,
        roomCode: '1234',
        controlledSeat: 2,
      }),
    { initialProps: { revision: 1, currentState: result } },
  );
  await waitFor(() => expect(hook.result.current.view).toBe(result));
  hook.rerender({ revision: 2, currentState: next });
  expect(hook.result.current.view).toBeNull();
});

it('never carries one seat’s private view over to another seat', async () => {
  const state = toDecryptoTestView(
    prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
  );
  const other = deferredView();
  vi.mocked(readDecryptoTakeoverView)
    .mockResolvedValueOnce({ seat: 2, state })
    .mockReturnValueOnce(other.promise);
  const { result, rerender } = renderHook(
    (controlledSeat: number) =>
      useDecryptoTakeoverView({ state, revision: 1, roomCode: '1234', controlledSeat }),
    { initialProps: 2 },
  );
  await waitFor(() => expect(result.current.view).toBe(state));
  rerender(3);
  expect(result.current.view).toBeNull();
  expect(result.current.isMissing).toBe(true);
  await act(async () => other.resolve({ seat: 3, state }));
  expect(result.current.isMissing).toBe(false);
});

it('reports a private-view read error and lets the user retry instead of using hidden placeholders', async () => {
  const state = toDecryptoTestView(
    prepareDecryptoTestGame(startDecryptoTestGame(buildDecryptoTestLobby())),
  );
  const error = new Error('unavailable');
  vi.mocked(readDecryptoTakeoverView)
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce({ seat: 2, state });
  const { result } = renderHook(() =>
    useDecryptoTakeoverView({ state, revision: 1, roomCode: '1234', controlledSeat: 2 }),
  );
  await waitFor(() => expect(result.current.hasError).toBe(true));
  expect(result.current.view).toBeNull();
  expect(handleError).toHaveBeenCalledWith(error, expect.objectContaining({ feedback: 'toast' }));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.view).toBe(state));
  expect(result.current.hasError).toBe(false);
});
