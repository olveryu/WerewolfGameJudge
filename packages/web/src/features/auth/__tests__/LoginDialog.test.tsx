import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import { LoginDialog, LoginOptions } from '@/features/auth/LoginDialog';
import { type LoginOutcome, type LoginRequest, requestLogin } from '@/features/auth/loginRequests';

const auth = vi.hoisted(() => ({ user: null as { isAnonymous: boolean } | null }));
// The appearance page's entry images are warmed through the query cache, which these tests leave out.
vi.mock('@/features/product/appearanceEntryImages', () => ({ useWarmAppearancePage: () => {} }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: auth.user, loading: false, error: null }),
}));
const toastSuccess = vi.hoisted(() => vi.fn());
const emailSignUp = vi.hoisted(() => vi.fn());
const showErrorToast = vi.hoisted(() => vi.fn());
vi.mock('@/utils/alertPresets', () => ({ showErrorToast }));
vi.mock('@/components/AppToaster', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/AppToaster')>();
  return { ...actual, toast: { ...actual.toast, success: toastSuccess } };
});
vi.mock('@/features/auth/authMutations', () => {
  const mutation = () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false });
  return {
    useSignOut: mutation,
    useSignInAnonymously: mutation,
    useSignInWithEmail: mutation,
    useSignUpWithEmail: () => ({ mutateAsync: emailSignUp, isPending: false }),
    useForgotPassword: mutation,
    useResetPassword: mutation,
  };
});

function openLogin(
  request: LoginRequest,
  user: { isAnonymous: boolean } | null = null,
): Promise<LoginOutcome> {
  auth.user = user;
  const router = createMemoryRouter([{ path: '/', element: <LoginDialog /> }]);
  render(<RouterProvider router={router} />);
  // The login request is module state shared by every test: withdraw this test's request when it
  // finishes so the next test's dialog starts from its own request, not a form left open here.
  const withdraw = new AbortController();
  onTestFinished(() => {
    withdraw.abort();
  });
  let outcome: Promise<LoginOutcome> | undefined;
  act(() => {
    outcome = requestLogin(request, withdraw.signal);
  });
  if (outcome === undefined) throw new Error('requestLogin did not run');
  return outcome;
}

describe('LoginDialog email form', () => {
  it('opened straight into one fixed form, names the form only in the dialog title', async () => {
    void openLogin({
      title: '绑定邮箱',
      startWith: 'emailSignUp',
      intent: 'bind',
      showToggleMode: false,
    });

    expect(await screen.findByRole('dialog', { name: '绑定邮箱' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    expect(screen.getByRole('button', { name: '绑定' })).toBeInTheDocument();
  });

  it('follows the selected task without repeating the method picker instruction', async () => {
    void openLogin({ title: '登录', optionsSubtitle: '选择登录方式继续' });
    fireEvent.click(await screen.findByRole('button', { name: '邮箱注册' }));

    expect(screen.getByRole('dialog', { name: '注册账号' })).toBeVisible();
    expect(screen.queryByText('选择登录方式继续')).toBeNull();
    expect(screen.getAllByText('注册账号')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '注册' })).toBeInTheDocument();
  });

  it.each([
    ['bind', '绑定已有账号', '绑定'],
    ['register', '注册新邮箱', '注册'],
  ] as const)(
    'reports the requested %s task for the same account and rejection',
    async (intent, title, label) => {
      showErrorToast.mockClear();
      emailSignUp.mockRejectedValueOnce(new Error('EMAIL_ALREADY_REGISTERED'));
      void openLogin(
        { title, intent, startWith: 'emailSignUp', showToggleMode: false },
        { isAnonymous: false },
      );
      fireEvent.change(await screen.findByPlaceholderText('邮箱'), {
        target: { value: 'a@example.invalid' },
      });
      fireEvent.change(screen.getByPlaceholderText('密码'), { target: { value: 'secret1' } });
      fireEvent.click(screen.getByRole('button', { name: label }));
      await vi.waitFor(() =>
        expect(showErrorToast).toHaveBeenCalledWith(`${label}失败`, '该邮箱已注册'),
      );
      expect(screen.getByRole('dialog', { name: title })).toBeVisible();
    },
  );
});

describe('LoginDialog method keys', () => {
  it('ties each method key to the explanation shown under it', async () => {
    void openLogin({ title: '登录' });

    expect(await screen.findByRole('button', { name: '邮箱注册' })).toHaveAccessibleDescription(
      '注册后可设置昵称和自定义头像 免验证，输入即注册',
    );
    expect(screen.getByRole('button', { name: '邮箱登录' })).toHaveAccessibleDescription(
      '已有账号，回到你的专属形象',
    );
    expect(screen.getByRole('button', { name: '匿名登录' })).toHaveAccessibleDescription(
      GUEST_GROWTH_NOTICE,
    );
  });

  it('describes the guest bind key and offers no anonymous login', async () => {
    void openLogin(
      { title: '绑定邮箱', intent: 'bind', subtitle: GUEST_GROWTH_NOTICE },
      { isAnonymous: true },
    );

    expect(await screen.findByRole('button', { name: '绑定邮箱' })).toHaveAccessibleDescription(
      '绑定后可累计成长与战绩',
    );
    expect(screen.queryByRole('button', { name: '匿名登录' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '邮箱登录' }));
    expect(screen.getByRole('dialog', { name: '邮箱登录' })).toHaveAccessibleDescription(
      GUEST_GROWTH_NOTICE,
    );
    fireEvent.change(screen.getByPlaceholderText('邮箱'), {
      target: { value: 'a@example.invalid' },
    });
    fireEvent.click(screen.getByRole('button', { name: '返回绑定邮箱' }));
    expect(screen.getByRole('dialog', { name: '绑定邮箱' })).toBeVisible();
    expect(screen.getByPlaceholderText('邮箱')).toHaveFocus();
    expect(screen.getByPlaceholderText('邮箱')).toHaveValue('a@example.invalid');
    expect(screen.getByRole('button', { name: '绑定' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '返回' }));
    expect(screen.getByRole('button', { name: '邮箱登录' })).toHaveFocus();
  });

  it('offers no anonymous login for a request that sets offerAnonymous false', async () => {
    void openLogin({ title: '登录', subtitle: '登录后即可开卡包', offerAnonymous: false });

    expect(await screen.findByRole('button', { name: '邮箱注册' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '邮箱登录' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '匿名登录' })).toBeNull();
  });
});

describe('LoginOptions email method keys', () => {
  it('an open key (the dialog moving to its email step) runs at once and never waits', () => {
    auth.user = null;
    const onSignUp = vi.fn();
    render(
      <LoginOptions
        emailSignUpKey={{ onClick: onSignUp }}
        emailSignInKey={{ onClick: vi.fn() }}
        offerAnonymous
        onBrowseAvatars={vi.fn()}
      />,
    );
    const signUp = screen.getByRole('button', { name: '邮箱注册' });
    fireEvent.click(signUp);
    expect(onSignUp).toHaveBeenCalledTimes(1);
    expect(signUp).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '邮箱登录' })).toBeEnabled();
    fireEvent.click(signUp);
    expect(onSignUp).toHaveBeenCalledTimes(2);
  });

  it('a submit key (the Settings list opening the login dialog) is busy until its work settles', async () => {
    auth.user = null;
    let settle: () => void = () => undefined;
    const action = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    render(
      <LoginOptions
        emailSignUpKey={{ submit: { key: 'emailSignUp', label: '邮箱注册', action } }}
        emailSignInKey={{ submit: { key: 'emailSignIn', label: '邮箱登录', action: vi.fn() } }}
        offerAnonymous
        onBrowseAvatars={vi.fn()}
      />,
    );
    const signUp = screen.getByRole('button', { name: '邮箱注册' });
    fireEvent.click(signUp);
    expect(action).toHaveBeenCalledTimes(1);
    expect(signUp).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '邮箱登录' })).toBeDisabled();
    fireEvent.click(signUp);
    expect(action).toHaveBeenCalledTimes(1);

    await act(async () => {
      settle();
      await Promise.resolve();
    });
    expect(signUp).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: '邮箱登录' })).toBeEnabled();
  });

  it('in the dialog, each email method opens its email form', async () => {
    void openLogin({ title: '登录' });
    fireEvent.click(await screen.findByRole('button', { name: '邮箱注册' }));
    expect(screen.getByRole('dialog', { name: '注册账号' })).toBeInTheDocument();
  });
});

describe('LoginDialog 登录成功', () => {
  async function signInWithEmail() {
    fireEvent.click(await screen.findByRole('button', { name: '邮箱登录' }));
    fireEvent.change(screen.getByPlaceholderText('邮箱'), { target: { value: 'a@b.cn' } });
    fireEvent.change(screen.getByPlaceholderText('密码'), { target: { value: 'secret1' } });
    fireEvent.click(screen.getByRole('button', { name: '登录' }));
  }

  it('an anonymous sign-in that carries on the caller’s action settles signedIn without a toast', async () => {
    toastSuccess.mockClear();
    const outcome = openLogin({ title: '登录' });
    fireEvent.click(await screen.findByRole('button', { name: '匿名登录' }));
    await expect(outcome).resolves.toBe('signedIn');
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('an anonymous sign-in for a request that sets showSuccessOnLogin toasts 登录成功 once', async () => {
    toastSuccess.mockClear();
    const outcome = openLogin({ title: '会话已过期，请重新登录', showSuccessOnLogin: true });
    fireEvent.click(await screen.findByRole('button', { name: '匿名登录' }));
    await expect(outcome).resolves.toBe('signedIn');
    expect(toastSuccess).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith('登录成功');
  });

  it('an email sign-in follows the same rule', async () => {
    toastSuccess.mockClear();
    const silent = openLogin({ title: '登录' });
    await signInWithEmail();
    await expect(silent).resolves.toBe('signedIn');
    expect(toastSuccess).not.toHaveBeenCalled();
  });

  it('an email sign-in for a request that sets showSuccessOnLogin toasts 登录成功 once', async () => {
    toastSuccess.mockClear();
    const announced = openLogin({ title: '登录', showSuccessOnLogin: true });
    await signInWithEmail();
    await expect(announced).resolves.toBe('signedIn');
    expect(toastSuccess).toHaveBeenCalledTimes(1);
    expect(toastSuccess).toHaveBeenCalledWith('登录成功');
  });

  it('the inline Settings list signs in anonymously without a toast', async () => {
    toastSuccess.mockClear();
    auth.user = null;
    const onSignedIn = vi.fn();
    render(
      <LoginOptions
        emailSignUpKey={{ onClick: vi.fn() }}
        emailSignInKey={{ onClick: vi.fn() }}
        offerAnonymous
        onBrowseAvatars={vi.fn()}
        onSignedIn={onSignedIn}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '匿名登录' }));
    await vi.waitFor(() => {
      expect(onSignedIn).toHaveBeenCalledTimes(1);
    });
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
