/**
 * The dialog's flow belongs to one login request: a newer request that supersedes the open one
 * starts at its own first step, even when it carries the same wording.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { LoginDialog } from '@/features/auth/LoginDialog';
import { requestLogin } from '@/features/auth/loginRequests';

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
    useForgotPassword: idle,
    useResetPassword: idle,
  };
});
vi.mock('@/components/AppToaster', () => ({
  toast: { success: vi.fn(), notice: vi.fn(), info: vi.fn() },
}));

const controllers: AbortController[] = [];

function openLogin(request: Parameters<typeof requestLogin>[0]) {
  const controller = new AbortController();
  controllers.push(controller);
  act(() => {
    void requestLogin(request, controller.signal);
  });
}

// Unmount first: withdrawing the requests then reaches no mounted dialog (no update outside act).
afterEach(() => {
  cleanup();
  for (const controller of controllers.splice(0)) controller.abort();
});

it('restarts the flow when a same-titled request supersedes the open one', async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter([{ path: '/', element: <LoginDialog /> }]);
  render(<RouterProvider router={router} />);

  openLogin({ title: '登录', startWith: 'emailSignIn' });
  await user.click(await screen.findByRole('button', { name: '忘记密码？' }));
  expect(screen.getByRole('button', { name: '发送验证码' })).toBeInTheDocument();

  openLogin({ title: '登录', startWith: 'emailSignIn' });

  expect(screen.queryByRole('button', { name: '发送验证码' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '忘记密码？' })).toBeInTheDocument();
});
