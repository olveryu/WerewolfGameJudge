/** DialogKeys: a dialog's last row — the quiet way out first, the one filled step last. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { DialogKeys, type DialogKeysSpec } from '../DialogKeys';

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  const scoped = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
  return { ...actual, log: { ...actual.log, extend: () => scoped } };
});

function keyRow(): HTMLElement {
  const row = document.querySelector<HTMLElement>('.dialog-keys-row');
  if (row === null) throw new Error('Expected the keys row');
  return row;
}

describe('DialogKeys', () => {
  afterEach(() => warn.mockClear());

  it('draws the way out as a ghost key before the filled step', () => {
    render(
      <DialogKeys
        keys={{
          kind: 'confirm',
          size: 'md',
          dismiss: { label: '取消', onPress: vi.fn() },
          confirm: { label: '离开', tone: 'danger', onPress: vi.fn() },
        }}
      />,
    );
    const [first, second] = screen.getAllByRole('button');
    expect(first).toHaveTextContent('取消');
    expect(first).toHaveAttribute('data-variant', 'ghost');
    expect(second).toHaveTextContent('离开');
    expect(second).toHaveAttribute('data-variant', 'danger');
    expect(second).not.toHaveAttribute('data-tone');
    expect(keyRow()).toHaveAttribute('data-layout', 'row');
  });

  it('draws a default confirm as the primary key', () => {
    render(
      <DialogKeys
        keys={{
          kind: 'confirm',
          size: 'lg',
          confirm: { label: '知道了', tone: 'default', onPress: vi.fn() },
        }}
      />,
    );
    const key = screen.getByRole('button', { name: '知道了' });
    expect(key).toHaveAttribute('data-variant', 'primary');
    // The confirm's tone picks the variant; it is not Button's faction tone (which repaints the fill).
    expect(key).not.toHaveAttribute('data-tone');
  });

  it('centres a lone way out', () => {
    render(
      <DialogKeys
        keys={{ kind: 'dismiss', size: 'lg', dismiss: { label: '关闭', onPress: vi.fn() } }}
      />,
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(keyRow()).toHaveAttribute('data-layout', 'quiet');
  });

  it('holds the other key while a press runs, then releases it', async () => {
    let settle: () => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <DialogKeys
        keys={{
          kind: 'confirm',
          size: 'md',
          dismiss: { label: '取消', onPress: vi.fn() },
          confirm: { label: '确定', tone: 'default', onPress: onConfirm },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
    await act(async () => settle());
    expect(screen.getByRole('button', { name: '取消' })).toBeEnabled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('logs a rejected press and keeps the keys usable for a retry', async () => {
    const failure = new Error('network');
    render(
      <DialogKeys
        keys={{
          kind: 'confirm',
          size: 'md',
          confirm: { label: '提交', tone: 'default', onPress: () => Promise.reject(failure) },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('提交'), failure),
    );
    expect(screen.getByRole('button', { name: '提交' })).toBeEnabled();
  });

  it('cannot be written without a key, nor with a confirm on a dismiss-only row', () => {
    // @ts-expect-error A keys row names at least one key.
    const empty: DialogKeysSpec = { size: 'md' };
    const dismissOnly: DialogKeysSpec = {
      kind: 'dismiss',
      size: 'md',
      dismiss: { label: '关闭', onPress: vi.fn() },
      // @ts-expect-error A dismiss-only row has no filled key.
      confirm: { label: '确定', tone: 'default', onPress: vi.fn() },
    };
    expect([empty, dismissOnly]).toHaveLength(2);
  });
});
