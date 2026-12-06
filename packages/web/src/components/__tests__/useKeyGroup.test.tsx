/**
 * useKeyGroup: the owner of a screen's own async presses. The pressed key is busy (focus kept,
 * presses swallowed), the group's other keys are held, and the group frees when the work settles.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';

import { Button } from '../Button';
import { useKeyGroup } from '../useKeyGroup';

const { warn, error } = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  const scoped = { debug: vi.fn(), info: vi.fn(), warn, error };
  return { ...actual, log: { ...actual.log, extend: () => scoped } };
});

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Pair({ save, remove }: { save: () => Promise<void>; remove: () => Promise<void> }) {
  const keys = useKeyGroup<'save' | 'remove'>('测试组');
  return (
    <>
      <Button {...keys.key('save', '保存', save)}>保存</Button>
      <Button {...keys.key('remove', '删除', remove)}>删除</Button>
      <output aria-label="在途">{keys.pending ?? '无'}</output>
    </>
  );
}

describe('useKeyGroup', () => {
  afterEach(() => {
    warn.mockClear();
    error.mockClear();
  });

  it('keeps the pressed key busy and focused, holds the others, and frees the group after', async () => {
    const work = deferred();
    const save = vi.fn(() => work.promise);
    const remove = vi.fn(() => Promise.resolve());
    render(<Pair save={save} remove={remove} />);
    const saveKey = screen.getByRole('button', { name: '保存' });
    saveKey.focus();
    fireEvent.click(saveKey);

    expect(saveKey).toBeEnabled();
    expect(saveKey).toHaveFocus();
    expect(saveKey).toHaveAttribute('aria-busy', 'true');
    expect(saveKey).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: '删除' })).toBeDisabled();
    expect(screen.getByRole('status', { name: '在途' })).toHaveTextContent('save');

    fireEvent.click(saveKey);
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => work.resolve());
    expect(saveKey).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    expect(screen.getByRole('status', { name: '在途' })).toHaveTextContent('无');
  });

  it('logs a rejection with its scope and key, and frees the group for a retry', async () => {
    const failure = new Error('network');
    const save = vi.fn(() => Promise.reject(failure));
    render(<Pair save={save} remove={() => Promise.resolve()} />);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ scope: '测试组', key: 'save', label: '保存', error: failure }),
      ),
    );
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('fails fast when a key that bypassed its props is pressed mid-flight', () => {
    const work = deferred();
    const bind = vi.fn<(onClick: () => void) => void>();
    function Bypass({ onBind }: { onBind: (onClick: () => void) => void }) {
      const keys = useKeyGroup<'save'>('测试组');
      const press = keys.key('save', '保存', () => work.promise);
      useEffect(() => onBind(press.onClick));
      return <Button {...press}>保存</Button>;
    }
    render(<Bypass onBind={bind} />);
    // The handler of the idle render: what a key that ignored `loading` would still call.
    const idlePress = bind.mock.calls[0]?.[0];
    if (idlePress === undefined) throw new Error('Expected the idle handler');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(() => idlePress()).toThrow(
      '[FAIL-FAST] 测试组: key "保存" pressed while "save" is in flight',
    );
    expect(error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ scope: '测试组', key: 'save', running: 'save' }),
    );
  });

  it('frees the group and fails fast when a press throws before returning its work', () => {
    const failure = new Error('bug');
    const bind = vi.fn<(onClick: () => void) => void>();
    const remove = vi.fn(() => Promise.resolve());
    function Throwing({ onBind }: { onBind: (onClick: () => void) => void }) {
      const keys = useKeyGroup<'save' | 'remove'>('测试组');
      const press = keys.key('save', '保存', () => {
        throw failure;
      });
      useEffect(() => onBind(press.onClick));
      return (
        <>
          <Button {...press}>保存</Button>
          <Button {...keys.key('remove', '删除', remove)}>删除</Button>
        </>
      );
    }
    render(<Throwing onBind={bind} />);
    const press = bind.mock.calls[0]?.[0];
    if (press === undefined) throw new Error('Expected the idle handler');
    expect(() => act(() => press())).toThrow(failure);
    expect(error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ scope: '测试组', key: 'save', error: failure }),
    );
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '保存' })).not.toHaveAttribute('aria-busy');
  });

  it('binds a form: Enter and the submit key run the submission once while it is in flight', async () => {
    const user = userEvent.setup();
    const work = deferred();
    const onSubmit = vi.fn(() => work.promise);
    function Form() {
      const keys = useKeyGroup<'submit'>('表单');
      const form = keys.form('submit', '登录', onSubmit);
      return (
        <form aria-label="登录" onSubmit={form.onSubmit}>
          <input aria-label="邮箱" />
          <Button type="submit" {...form.state}>
            登录
          </Button>
        </form>
      );
    }
    render(<Form />);
    await user.type(screen.getByRole('textbox', { name: '邮箱' }), 'a{Enter}');
    await user.type(screen.getByRole('textbox', { name: '邮箱' }), '{Enter}');
    await user.click(screen.getByRole('button', { name: '登录' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: '登录' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => work.resolve());
    expect(screen.getByRole('button', { name: '登录' })).not.toHaveAttribute('aria-busy');
  });

  it('holds every key while outside work runs, and keeps a key whose own press runs busy', () => {
    function Held({ heldBy }: { heldBy: boolean }) {
      const keys = useKeyGroup<'retry'>('外部', { heldBy });
      return (
        <>
          <Button {...keys.key('retry', '重试', () => new Promise(() => undefined))}>重试</Button>
          <Button {...keys.step(() => undefined)}>下一步</Button>
          <output aria-label="上传">{keys.state('retry').disabled ? 'held' : 'free'}</output>
        </>
      );
    }
    const { rerender } = render(<Held heldBy />);
    expect(screen.getByRole('button', { name: '重试' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一步' })).toBeDisabled();
    expect(screen.getByRole('status', { name: '上传' })).toHaveTextContent('held');

    rerender(<Held heldBy={false} />);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    rerender(<Held heldBy />);
    expect(screen.getByRole('button', { name: '重试' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '重试' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '下一步' })).toBeDisabled();
  });
});
