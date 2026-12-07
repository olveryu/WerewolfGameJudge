import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import { LoginDialog, LoginOptions } from '@/features/auth/LoginDialog';
import { type LoginRequest, requestLogin } from '@/features/auth/loginRequests';

const auth = vi.hoisted(() => ({ user: null as { isAnonymous: boolean } | null }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: auth.user, loading: false, error: null }),
}));
vi.mock('@/features/auth/authMutations', () => {
  const mutation = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    useSignOut: mutation,
    useSignInAnonymously: mutation,
    useSignInWithEmail: mutation,
    useSignUpWithEmail: mutation,
    useForgotPassword: mutation,
    useResetPassword: mutation,
  };
});

function openLogin(request: LoginRequest, user: { isAnonymous: boolean } | null = null) {
  auth.user = user;
  const router = createMemoryRouter([{ path: '/', element: <LoginDialog /> }]);
  render(<RouterProvider router={router} />);
  // The login request is module state shared by every test: withdraw this test's request when it
  // finishes so the next test's dialog starts from its own request, not a form left open here.
  const withdraw = new AbortController();
  onTestFinished(() => {
    withdraw.abort();
  });
  act(() => {
    void requestLogin(request, withdraw.signal);
  });
}

describe('LoginDialog email form', () => {
  it('opened straight into one fixed form, names the form only in the dialog title', async () => {
    openLogin({
      title: '绑定邮箱',
      startWith: 'emailSignUp',
      signUpLabel: '绑定',
      showToggleMode: false,
    });

    expect(await screen.findByRole('dialog', { name: '绑定邮箱' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
    expect(screen.getByRole('button', { name: '绑定' })).toBeInTheDocument();
  });

  it('keeps the form heading and the default label when the form can switch mode', async () => {
    openLogin({ title: '登录', startWith: 'emailSignUp' });

    expect(await screen.findByRole('heading', { level: 3, name: '注册账号' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '注册' })).toBeInTheDocument();
  });
});

describe('LoginDialog method keys', () => {
  it('ties each method key to the explanation shown under it', async () => {
    openLogin({ title: '登录' });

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
    openLogin({ title: '登录' }, { isAnonymous: true });

    expect(await screen.findByRole('button', { name: '绑定邮箱' })).toHaveAccessibleDescription(
      '绑定后可累计成长与战绩 免验证，输入即注册',
    );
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
    openLogin({ title: '登录' });
    fireEvent.click(await screen.findByRole('button', { name: '邮箱注册' }));
    expect(screen.getByRole('heading', { level: 3, name: '注册账号' })).toBeInTheDocument();
  });
});
