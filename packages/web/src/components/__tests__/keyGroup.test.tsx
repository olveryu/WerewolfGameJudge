/**
 * Key groups (keyGroup.tsx): a submit key reads its group from context. The pressed key is busy
 * (focus kept, presses swallowed), the group's other submit keys are held, open keys stay
 * pressable, and the group frees when the work settles.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';

import { Button } from '../Button';
import { DraftFieldset } from '../DraftFieldset';
import { KeyGroupProvider, pressSubmitKey, useKeyGroup, useKeyGroupContext } from '../keyGroup';
import type { SubmitKey } from '../keyPress';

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

const submitKey = (key: string, label: string, action: () => Promise<unknown>): SubmitKey => ({
  key,
  label,
  action,
});

function Pair({
  save,
  remove,
  onOpen = () => undefined,
}: {
  save: () => Promise<void>;
  remove: () => Promise<void>;
  onOpen?: () => void;
}) {
  const keys = useKeyGroup('测试组');
  return (
    <KeyGroupProvider group={keys}>
      <Button submit={submitKey('save', '保存', save)}>保存</Button>
      <Button submit={submitKey('remove', '删除', remove)}>删除</Button>
      <Button onClick={onOpen}>查看</Button>
      <output aria-label="在途">
        {keys.lookOf('save').busy ? 'save' : keys.lookOf('remove').busy ? 'remove' : '无'}
      </output>
    </KeyGroupProvider>
  );
}

describe('key groups', () => {
  afterEach(() => {
    warn.mockClear();
    error.mockClear();
  });

  it('keeps the pressed key busy and focused, holds the other submit key, and frees after', async () => {
    const work = deferred();
    const save = vi.fn(() => work.promise);
    const remove = vi.fn(() => Promise.resolve());
    const onOpen = vi.fn();
    render(<Pair save={save} remove={remove} onOpen={onOpen} />);
    const saveKey = screen.getByRole('button', { name: '保存' });
    saveKey.focus();
    fireEvent.click(saveKey);

    expect(saveKey).toBeEnabled();
    expect(saveKey).toHaveFocus();
    expect(saveKey).toHaveAttribute('aria-busy', 'true');
    expect(saveKey).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: '删除' })).toBeDisabled();
    expect(screen.getByRole('status', { name: '在途' })).toHaveTextContent('save');

    // A second press of the busy key does not start its work again.
    fireEvent.click(saveKey);
    expect(save).toHaveBeenCalledTimes(1);
    // An open key never waits for the group.
    fireEvent.click(screen.getByRole('button', { name: '查看' }));
    expect(onOpen).toHaveBeenCalledOnce();

    await act(async () => work.resolve());
    expect(saveKey).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    expect(screen.getByRole('status', { name: '在途' })).toHaveTextContent('无');
  });

  it('starts the work once when two presses land before the busy look commits', () => {
    const save = vi.fn(() => new Promise<void>(() => undefined));
    function Twice() {
      const keys = useKeyGroup('测试组');
      const key = submitKey('save', '保存', save);
      return (
        <button
          type="button"
          onClick={() => {
            pressSubmitKey(keys, key);
            expect(() => pressSubmitKey(keys, key)).toThrow('[FAIL-FAST] 测试组');
          }}
        >
          连按
        </button>
      );
    }
    render(<Twice />);
    fireEvent.click(screen.getByRole('button', { name: '连按' }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('logs a rejection with its scope and key, and frees the group for a retry', async () => {
    const failure = new Error('network');
    const save = vi.fn(() => Promise.reject(failure));
    render(<Pair save={save} remove={() => Promise.resolve()} />);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ scope: '测试组', key: 'save', label: '保存' }),
        failure,
      ),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: '删除' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('fails fast when a press that bypassed the key components lands mid-flight', () => {
    const work = deferred();
    const bind = vi.fn<(press: () => void) => void>();
    function Bypass({ onBind }: { onBind: (press: () => void) => void }) {
      const keys = useKeyGroup('测试组');
      const key = submitKey('save', '保存', () => work.promise);
      useEffect(() => onBind(() => pressSubmitKey(keys, key)));
      return (
        <KeyGroupProvider group={keys}>
          <Button submit={key}>保存</Button>
        </KeyGroupProvider>
      );
    }
    render(<Bypass onBind={bind} />);
    // The handler of the idle render: what a surface that ignored the group's look would call.
    const idlePress = bind.mock.calls[0]?.[0];
    if (idlePress === undefined) throw new Error('Expected the idle handler');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(() => idlePress()).toThrow(
      '[FAIL-FAST] 测试组: key "保存" pressed while "保存" is in flight',
    );
    expect(error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        scope: '测试组',
        key: 'save',
        runningKey: 'save',
        runningLabel: '保存',
      }),
    );
  });

  it('rethrows a press that throws before returning its work, logged, and never holds the group', () => {
    const failure = new Error('bug');
    const remove = vi.fn(() => Promise.resolve());
    const bind = vi.fn<(press: () => void) => void>();
    function Throwing({ onBind }: { onBind: (press: () => void) => void }) {
      const keys = useKeyGroup('测试组');
      const key = submitKey('save', '保存', () => {
        throw failure;
      });
      useEffect(() => onBind(() => pressSubmitKey(keys, key)));
      return (
        <KeyGroupProvider group={keys}>
          <Button submit={key}>保存</Button>
          <Button submit={submitKey('remove', '删除', remove)}>删除</Button>
        </KeyGroupProvider>
      );
    }
    render(<Throwing onBind={bind} />);
    const press = bind.mock.calls[0]?.[0];
    if (press === undefined) throw new Error('Expected the idle handler');
    expect(() => act(() => press())).toThrow(failure);
    expect(error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ scope: '测试组', key: 'save' }),
      failure,
    );
    expect(screen.getByRole('button', { name: '删除' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '保存' })).not.toHaveAttribute('aria-busy');
  });

  it('keeps groups independent: one group settles while another group still runs', async () => {
    const other = deferred();
    const mine = deferred();
    render(
      <>
        <Pair save={() => other.promise} remove={() => Promise.resolve()} />
        <Pair save={() => mine.promise} remove={() => Promise.resolve()} />
      </>,
    );
    const [otherSave, mySave] = screen.getAllByRole('button', { name: '保存' });
    if (otherSave === undefined || mySave === undefined) throw new Error('Expected two groups');
    fireEvent.click(otherSave);
    fireEvent.click(mySave);
    await act(async () => mine.resolve());
    expect(mySave).not.toHaveAttribute('aria-busy');
    expect(otherSave).toHaveAttribute('aria-busy', 'true');
    await act(async () => other.resolve());
    expect(otherSave).not.toHaveAttribute('aria-busy');
  });

  it('asks first when the key declares a question, and keeps the work on the key', async () => {
    const work = deferred();
    const save = vi.fn(() => work.promise);
    let answer: (() => void) | null = null;
    function Asking() {
      const keys = useKeyGroup('测试组');
      return (
        <KeyGroupProvider group={keys}>
          <Button
            submit={{
              key: 'save',
              label: '保存',
              action: save,
              ask: (run) => {
                answer = run;
              },
            }}
          >
            保存
          </Button>
        </KeyGroupProvider>
      );
    }
    render(<Asking />);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(save).not.toHaveBeenCalled();
    if (answer === null) throw new Error('Expected the question to be asked');
    act(() => answer?.());
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '保存' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => work.resolve());
  });

  it('binds a form: Enter and the submit key run the submission once while it is in flight', async () => {
    const user = userEvent.setup();
    const work = deferred();
    const onSubmit = vi.fn(() => work.promise);
    function Form() {
      const keys = useKeyGroup('表单');
      const login = submitKey('login', '登录', onSubmit);
      return (
        <KeyGroupProvider group={keys}>
          <form aria-label="登录" {...keys.form(login)}>
            <input aria-label="邮箱" />
            <Button type="submit" submit={login}>
              登录
            </Button>
          </form>
        </KeyGroupProvider>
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

  it('holds every submit key and draft while outside work runs', () => {
    function Held({ heldBy }: { heldBy: boolean }) {
      const keys = useKeyGroup('外部', { heldBy });
      return (
        <KeyGroupProvider group={keys}>
          <Button submit={submitKey('retry', '重试', () => new Promise(() => undefined))}>
            重试
          </Button>
          <DraftFieldset legend="草稿">
            <Button onClick={() => undefined}>清空</Button>
          </DraftFieldset>
        </KeyGroupProvider>
      );
    }
    const { rerender } = render(<Held heldBy />);
    expect(screen.getByRole('button', { name: '重试' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '清空' })).toBeDisabled();

    rerender(<Held heldBy={false} />);
    expect(screen.getByRole('button', { name: '清空' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    rerender(<Held heldBy />);
    expect(screen.getByRole('button', { name: '重试' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '重试' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '清空' })).toBeDisabled();
  });

  it('freezes a draft only while one of the keys that submit it runs (submittedBy)', async () => {
    const save = deferred();
    const other = deferred();
    function Draft() {
      const keys = useKeyGroup('草稿');
      return (
        <KeyGroupProvider group={keys}>
          <DraftFieldset legend="名字" submittedBy={['save']}>
            <input aria-label="名字" />
          </DraftFieldset>
          <Button submit={submitKey('save', '保存', () => save.promise)}>保存</Button>
          <Button submit={submitKey('other', '刷新', () => other.promise)}>刷新</Button>
        </KeyGroupProvider>
      );
    }
    render(<Draft />);
    fireEvent.click(screen.getByRole('button', { name: '刷新' }));
    expect(screen.getByRole('group', { name: '名字' })).toBeEnabled();
    await act(async () => other.resolve());
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByRole('group', { name: '名字' })).toBeDisabled();
    await act(async () => save.resolve());
    expect(screen.getByRole('group', { name: '名字' })).toBeEnabled();
  });

  it('fails fast when a submit key or a draft renders outside a group', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(<Button submit={submitKey('save', '保存', () => Promise.resolve())}>保存</Button>),
    ).toThrow('[FAIL-FAST] submit key "保存" rendered outside a KeyGroupProvider');
    function Reader() {
      useKeyGroupContext('读者');
      return null;
    }
    expect(() => render(<Reader />)).toThrow(
      '[FAIL-FAST] 读者 rendered outside a KeyGroupProvider',
    );
  });
});
