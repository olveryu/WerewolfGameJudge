import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GUEST_GROWTH_NOTICE } from '@/features/auth/guestPolicy';
import { LoginDialog } from '@/features/auth/LoginDialog';
import { type LoginRequest, requestLogin } from '@/features/auth/loginRequests';

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: null, loading: false, error: null }),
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

// The login request is module state shared by every test: withdraw each test's request so the
// next test's dialog starts from its own request, not a form left open by the previous one.
let withdraw: AbortController | null = null;

afterEach(async () => {
  await act(async () => {
    withdraw?.abort();
  });
  withdraw = null;
});

function openLogin(request: LoginRequest) {
  const router = createMemoryRouter([{ path: '/', element: <LoginDialog /> }]);
  render(<RouterProvider router={router} />);
  withdraw = new AbortController();
  const { signal } = withdraw;
  act(() => {
    void requestLogin(request, signal);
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
});
