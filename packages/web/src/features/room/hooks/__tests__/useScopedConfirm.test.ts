/** A question about one subject is taken back as soon as that subject is gone. */
import { renderHook } from '@testing-library/react';

import { alertStore, dismissAlert } from '@/utils/alert';

import { useScopedConfirm } from '../useScopedConfirm';

const title = () => alertStore.getSnapshot()?.title ?? null;

beforeEach(() => {
  const alert = alertStore.getSnapshot();
  if (alert !== null) dismissAlert(alert.generation);
});

function setup(subject: string | null) {
  return renderHook(
    (props: { readonly subject: string | null }) =>
      useScopedConfirm((key) => (key === 'skip' ? props.subject : null)),
    { initialProps: { subject } },
  );
}

it('keeps the question while its subject stays, however often the owner renders', () => {
  const view = setup('turn-4');
  view.result.current('skip', 'turn-4', { label: '跳过？', onConfirm: vi.fn() });
  view.rerender({ subject: 'turn-4' });
  view.rerender({ subject: 'turn-4' });
  expect(title()).toBe('跳过？');
});

it.each([['turn-5'], [null]])('withdraws the question once its subject becomes %s', (next) => {
  const onConfirm = vi.fn();
  const view = setup('turn-4');
  view.result.current('skip', 'turn-4', { label: '跳过？', onConfirm });
  view.rerender({ subject: next });
  expect(title()).toBeNull();
  expect(onConfirm).not.toHaveBeenCalled();
});

it('withdraws the question when its owner leaves the page', () => {
  const view = setup('turn-4');
  view.result.current('skip', 'turn-4', { label: '跳过？', onConfirm: vi.fn() });
  view.unmount();
  expect(title()).toBeNull();
});

it('leaves a later question of someone else alone', () => {
  const view = setup('turn-4');
  view.result.current('skip', 'turn-4', { label: '跳过？', onConfirm: vi.fn() });
  const other = renderHook(() => useScopedConfirm(() => 'game-1'));
  other.result.current('restart', 'game-1', { label: '重新开始？', onConfirm: vi.fn() });
  view.rerender({ subject: 'turn-5' });
  expect(title()).toBe('重新开始？');
});
