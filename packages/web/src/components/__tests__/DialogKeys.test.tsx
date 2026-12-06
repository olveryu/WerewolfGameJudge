/** DialogKeys: a dialog's last row — the quiet way out first, the one filled step last. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FormEvent } from 'react';

import { type DialogKey, DialogKeys, type DialogKeysSpec, submitDialogKey } from '../DialogKeys';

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
          danger: true,
          dismiss: { label: '取消', onPress: vi.fn() },
          confirm: { label: '离开', onPress: vi.fn() },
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
          confirm: { label: '知道了', onPress: vi.fn() },
        }}
      />,
    );
    const key = screen.getByRole('button', { name: '知道了' });
    expect(key).toHaveAttribute('data-variant', 'primary');
    // The row's `danger` picks the variant; Button's faction tone (which repaints the fill) stays off.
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
          confirm: { label: '确定', onPress: onConfirm },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    expect(screen.getByRole('button', { name: '取消' })).toBeDisabled();
    // The pressed key stays focusable and busy; a second press is swallowed.
    const confirm = screen.getByRole('button', { name: '确定' });
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirm);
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
          confirm: { label: '提交', onPress: () => Promise.reject(failure) },
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ scope: 'DialogKeys', label: '提交', error: failure }),
      ),
    );
    expect(screen.getByRole('button', { name: '提交' })).toBeEnabled();
  });

  it('submits its form through a submit key, which stays focusable while the form sends', () => {
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
    const view = render(
      <>
        <form id="sample-form" onSubmit={onSubmit} />
        <DialogKeys
          keys={{
            kind: 'submit',
            size: 'md',
            submit: {
              label: '提交',
              ...submitDialogKey('sample-form', { loading: false, disabled: false }),
            },
          }}
        />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    view.rerender(
      <>
        <form id="sample-form" onSubmit={onSubmit} />
        <DialogKeys
          keys={{
            kind: 'submit',
            size: 'md',
            submit: {
              label: '提交',
              ...submitDialogKey('sample-form', { loading: true, disabled: false }),
            },
          }}
        />
      </>,
    );
    const busy = screen.getByRole('button', { name: '提交' });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(busy).not.toBeDisabled();
    fireEvent.click(busy);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('cannot be written without a key, nor with a confirm on a dismiss-only row', () => {
    // @ts-expect-error A keys row names at least one key.
    const empty: DialogKeysSpec = { size: 'md' };
    const dismissOnly: DialogKeysSpec = {
      kind: 'dismiss',
      size: 'md',
      dismiss: { label: '关闭', onPress: vi.fn() },
      // @ts-expect-error A dismiss-only row has no filled key.
      confirm: { label: '确定', onPress: vi.fn() },
    };
    expect([empty, dismissOnly]).toHaveLength(2);
  });

  it("cannot hand Button's faction tone to a key, nor mark a dismiss-only row dangerous", () => {
    const toned: DialogKeysSpec = {
      kind: 'confirm',
      size: 'md',
      // @ts-expect-error A key has no tone: the row's `danger` decides how the confirm is drawn.
      confirm: { label: '离开', tone: 'danger', onPress: vi.fn() },
    };
    const dismissToned: DialogKey = {
      label: '取消',
      // @ts-expect-error Button's faction tone never reaches a dialog key.
      tone: 'wolf',
      onPress: vi.fn(),
    };
    // @ts-expect-error Only a filled key can be dangerous.
    const dangerousDismiss: DialogKeysSpec = {
      kind: 'dismiss',
      size: 'md',
      danger: true,
      dismiss: { label: '关闭', onPress: vi.fn() },
    };
    expect([toned, dismissToned, dangerousDismiss]).toHaveLength(3);
  });
});
