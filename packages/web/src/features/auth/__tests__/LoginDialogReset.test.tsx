/**
 * The reset-password step is one key group: while 「重新发送」 runs the reset submit key is held,
 * by press and by Enter in a field, and the resend key stays focused and busy.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { LoginDialog } from '@/features/auth/LoginDialog';
import { requestLogin } from '@/features/auth/loginRequests';

const mocks = vi.hoisted(() => ({
  forgot: vi.fn<(email: string) => Promise<void>>(),
  reset: vi.fn<(input: { email: string; code: string; newPassword: string }) => Promise<void>>(),
}));

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({ user: null, loading: false, error: null }),
}));
vi.mock('@/features/auth/authMutations', () => {
  const idle = () => ({ mutateAsync: vi.fn(), isPending: false });
  return {
    useSignOut: idle,
    useSignInAnonymously: idle,
    useSignInWithEmail: idle,
    useSignUpWithEmail: idle,
    useForgotPassword: () => ({ mutateAsync: mocks.forgot, isPending: false }),
    useResetPassword: () => ({ mutateAsync: mocks.reset, isPending: false }),
  };
});
vi.mock('@/components/AppToaster', () => ({
  toast: { success: vi.fn(), notice: vi.fn(), info: vi.fn() },
}));

function renderDialog() {
  const router = createMemoryRouter([{ path: '/', element: <LoginDialog /> }]);
  render(<RouterProvider router={router} />);
}

it('holds the reset submit key while the code is being resent', async () => {
  const user = userEvent.setup();
  renderDialog();
  act(() => {
    void requestLogin({ title: '登录', startWith: 'emailSignIn' });
  });
  await user.click(await screen.findByRole('button', { name: '忘记密码？' }));
  expect(screen.getByRole('dialog', { name: '忘记密码' })).toBeVisible();
  expect(screen.getByPlaceholderText('邮箱')).toHaveFocus();
  await user.type(screen.getByPlaceholderText('邮箱'), 'a@b.com');
  mocks.forgot.mockResolvedValueOnce();
  await user.click(screen.getByRole('button', { name: '发送验证码' }));

  let resent: () => void = () => undefined;
  mocks.forgot.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      resent = resolve;
    }),
  );
  expect(await screen.findByPlaceholderText('6位验证码')).toHaveFocus();
  await user.keyboard('123456');
  expect(screen.getByRole('dialog', { name: '重置密码' })).toHaveAccessibleName('重置密码');
  await user.type(screen.getByPlaceholderText('新密码（至少6位）'), 'secret1');
  const resend = screen.getByRole('button', { name: '没收到？重新发送' });
  await user.click(resend);

  expect(resend).toHaveAttribute('aria-busy', 'true');
  expect(resend).toHaveFocus();
  expect(screen.getByRole('button', { name: '重置密码' })).toBeDisabled();
  // A step key opens a step: it never waits for the group (main keeps it pressable too).
  expect(screen.getByRole('button', { name: '返回登录' })).toBeEnabled();
  await user.click(resend);
  expect(mocks.forgot).toHaveBeenCalledTimes(2);
  expect(mocks.reset).not.toHaveBeenCalled();

  await act(async () => resent());
  expect(screen.getByRole('button', { name: '重置密码' })).toBeEnabled();
});
