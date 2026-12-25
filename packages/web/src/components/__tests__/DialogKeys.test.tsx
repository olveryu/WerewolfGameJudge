/** DialogKeys: a dialog's last row — the quiet way out first, the one filled step last. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { type DialogKey, DialogKeys, type DialogKeysSpec } from '../DialogKeys';
import { KeyGroupProvider, useKeyGroup } from '../keyGroup';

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

  it('draws a submit key busy from its group while a dismiss (an open key) stays pressable', async () => {
    let settle: () => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    const onDismiss = vi.fn();
    function Row() {
      const keys = useKeyGroup('测试组');
      return (
        <KeyGroupProvider group={keys}>
          <DialogKeys
            keys={{
              kind: 'confirm',
              size: 'md',
              dismiss: { label: '取消', onPress: onDismiss },
              confirm: {
                label: '确定',
                submit: { key: 'confirm', label: '确定', action: onConfirm },
              },
            }}
          />
        </KeyGroupProvider>
      );
    }
    render(<Row />);
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    // The pressed key stays focusable and busy; a second press is swallowed.
    const confirm = screen.getByRole('button', { name: '确定' });
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onDismiss).toHaveBeenCalledOnce();
    await act(async () => settle());
    expect(confirm).not.toHaveAttribute('aria-busy');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('logs a rejected press with its group and keeps the key usable for a retry', async () => {
    const submit = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('network'));
    const durationMs: unknown = expect.any(Number);
    function Row() {
      const keys = useKeyGroup('测试组');
      return (
        <KeyGroupProvider group={keys}>
          <DialogKeys
            keys={{
              kind: 'confirm',
              size: 'md',
              confirm: {
                label: '提交',
                submit: { key: 'submit', label: '提交', action: submit },
              },
            }}
          />
        </KeyGroupProvider>
      );
    }
    render(<Row />);
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    await waitFor(() =>
      expect(warn.mock.calls).toStrictEqual([
        ['submit key rejected; the group is free again', { scope: '测试组', durationMs }],
      ]),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '提交' })).not.toHaveAttribute('aria-busy'),
    );
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    expect(submit).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '提交' })).not.toHaveAttribute('aria-busy'),
    );
    expect(warn).toHaveBeenCalledOnce();
  });

  it('submits its form through a submit key, which stays focusable while the form sends', async () => {
    let settle: () => void = () => undefined;
    const send = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    function Form() {
      const keys = useKeyGroup('表单');
      const submit = { key: 'send', label: '提交', action: send };
      return (
        <KeyGroupProvider group={keys}>
          <form id="sample-form" {...keys.form(submit)} />
          <DialogKeys
            keys={{
              kind: 'submit',
              size: 'md',
              submit: { label: '提交', form: 'sample-form', submit },
            }}
          />
        </KeyGroupProvider>
      );
    }
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: '提交' }));
    expect(send).toHaveBeenCalledTimes(1);
    const busy = screen.getByRole('button', { name: '提交' });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(busy).not.toBeDisabled();
    fireEvent.click(busy);
    expect(send).toHaveBeenCalledTimes(1);
    await act(async () => settle());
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
