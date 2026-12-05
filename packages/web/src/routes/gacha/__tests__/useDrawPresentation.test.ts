/** Result access does not require a machine completion callback; a pack waits for its opener. */
import { act, renderHook } from '@testing-library/react';

import type { DrawResultItem } from '@/features/gacha/services/gachaApi';

import { useDrawPresentation } from '../useDrawPresentation';

const results = [{ rewardId: 'reward', rarity: 'rare' }] as unknown as DrawResultItem[];
const five = Array.from({ length: 5 }, () => results[0]) as DrawResultItem[];

function openingOf(presentation: ReturnType<typeof useDrawPresentation>['presentation']) {
  if (presentation.phase === 'idle') throw new Error('Expected a draw in progress');
  return presentation.opening;
}

it('opens confirmed results without completion and can reopen after dismissal', () => {
  const cancel = vi.fn();
  const { result } = renderHook(() => useDrawPresentation(true, cancel));
  act(() => {
    result.current.begin('normal', 1);
    result.current.accept(results);
  });
  expect(result.current.presentation.phase).toBe('animating');
  act(() => result.current.land());
  expect(result.current.presentation).toMatchObject({
    phase: 'results',
    opening: { results, count: 1 },
  });
  act(() => result.current.dismiss());
  act(() => result.current.reopen());
  expect(result.current.presentation).toMatchObject({ phase: 'results', opening: { results } });
});

it('shows a single draw’s confirmed result when backgrounded or animation is disabled', () => {
  const cancel = vi.fn();
  const { result, rerender } = renderHook(
    ({ shouldAnimate }: { shouldAnimate: boolean }) => useDrawPresentation(shouldAnimate, cancel),
    { initialProps: { shouldAnimate: true } },
  );
  act(() => {
    result.current.begin('normal', 1);
    result.current.accept(results);
  });
  rerender({ shouldAnimate: false });
  expect(result.current.presentation.phase).toBe('results');
  act(() => {
    result.current.begin('normal', 1);
    result.current.accept(results);
  });
  expect(result.current.presentation.phase).toBe('results');
});

it('uses current visibility when an earlier request completes in the background', () => {
  const cancel = vi.fn();
  const { result, rerender } = renderHook(
    ({ shouldAnimate }: { shouldAnimate: boolean }) => useDrawPresentation(shouldAnimate, cancel),
    { initialProps: { shouldAnimate: true } },
  );
  const accept = result.current.accept;
  act(() => result.current.begin('normal', 1));
  rerender({ shouldAnimate: false });
  act(() => accept(results));
  expect(result.current.presentation).toMatchObject({ phase: 'results', opening: { results } });
});

it('keeps a multi-draw’s pack waiting for its opener, even with animation off', () => {
  const cancel = vi.fn();
  const { result } = renderHook(() => useDrawPresentation(false, cancel));
  act(() => result.current.begin('golden', 5));
  expect(result.current.presentation).toMatchObject({ phase: 'requesting' });
  expect(openingOf(result.current.presentation)).toEqual({
    drawType: 'golden',
    count: 5,
    results: null,
    reopened: false,
  });
  act(() => result.current.accept(five));
  expect(result.current.presentation.phase).toBe('animating');
  expect(openingOf(result.current.presentation).results).toBe(five);

  act(() => result.current.land());
  expect(openingOf(result.current.presentation).reopened).toBe(false);
  act(() => result.current.dismiss());
  act(() => result.current.reopen());
  expect(openingOf(result.current.presentation).reopened).toBe(true);
});

it('never reopens a dismissed pack from a late landing', () => {
  const { result } = renderHook(() => useDrawPresentation(true, vi.fn()));
  act(() => {
    result.current.begin('normal', 5);
    result.current.accept(five);
  });
  act(() => result.current.land());
  act(() => result.current.dismiss());
  expect(() => act(() => result.current.land())).toThrow(/FAIL-FAST/);
  expect(result.current.presentation.phase).toBe('dismissed');
});

it('only reopens a dismissed draw', () => {
  const { result } = renderHook(() => useDrawPresentation(true, vi.fn()));
  act(() => {
    result.current.begin('normal', 5);
    result.current.accept(five);
  });
  expect(() => act(() => result.current.reopen())).toThrow(/FAIL-FAST/);
});

it('fails fast on a confirmation with no draw requested', () => {
  const { result } = renderHook(() => useDrawPresentation(true, vi.fn()));
  expect(() => act(() => result.current.accept(results))).toThrow(/FAIL-FAST/);
});

it('fails fast on a draw of no cards', () => {
  const { result } = renderHook(() => useDrawPresentation(true, vi.fn()));
  expect(() => result.current.begin('normal', 0)).toThrow(/FAIL-FAST/);
});
