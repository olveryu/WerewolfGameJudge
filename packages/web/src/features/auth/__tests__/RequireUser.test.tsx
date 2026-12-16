import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '@/contexts/AuthContext';
import { loginRequestStore } from '@/features/auth/loginRequests';
import { RequireUser } from '@/features/auth/RequireUser';
import { exitRoomFlow } from '@/features/room/navigation/roomFlowNavigation';
import type { AuthSession, AuthUser } from '@/platform/auth/AuthSession';
import type { GetCurrentUserResponse } from '@/services/types/IAuthService';

const authService = vi.hoisted(() => ({
  getAuthSession: vi.fn<() => AuthSession | null>(),
  subscribeAuth: vi.fn<(callback: () => void) => () => void>(),
  waitForInit: vi.fn<() => Promise<void>>(),
  getCurrentUser: vi.fn<() => Promise<GetCurrentUserResponse | null>>(),
  onAuthExpired: vi.fn<(callback: () => void) => () => void>(),
  needsWechatLogin: false,
}));

vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ authService }),
}));
vi.mock('@/features/room/navigation/roomFlowNavigation', () => ({ exitRoomFlow: vi.fn() }));

const user: AuthUser = {
  id: 'room-user',
  email: null,
  is_anonymous: true,
  has_wechat: false,
  user_metadata: {
    display_name: null,
    avatar_url: null,
    custom_avatar_url: null,
    avatar_frame: null,
    seat_flair: null,
    name_style: null,
    equipped_effect: null,
    seat_animation: null,
  },
};

afterEach(() => {
  act(() => {
    loginRequestStore.getSnapshot()?.settle('cancelled');
  });
  vi.resetAllMocks();
});

describe('RequireUser on session expiry', () => {
  it('takes over the expiry sign-in: the room page asks 登录 without the toast flag and stays put', async () => {
    let session: AuthSession | null = { userId: user.id, initialUser: user };
    const authListeners = new Set<() => void>();
    const expiryListeners = new Set<() => void>();
    authService.getAuthSession.mockImplementation(() => session);
    authService.subscribeAuth.mockImplementation((listener) => {
      authListeners.add(listener);
      return () => authListeners.delete(listener);
    });
    authService.waitForInit.mockResolvedValue();
    authService.getCurrentUser.mockImplementation(async () =>
      session === null ? null : { data: { user } },
    );
    authService.onAuthExpired.mockImplementation((listener) => {
      expiryListeners.add(listener);
      return () => expiryListeners.delete(listener);
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter([
      {
        path: '/',
        element: <RequireUser loginSubtitle="登录后进入房间">{() => <p>Room page</p>}</RequireUser>,
      },
    ]);
    const view = render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>,
    );
    const asked: string[] = [];
    const stopRecording = loginRequestStore.subscribe(() => {
      const login = loginRequestStore.getSnapshot();
      if (login !== null) asked.push(login.request.title);
    });
    try {
      expect(await screen.findByText('Room page')).toBeInTheDocument();
      expect(expiryListeners.size).toBe(1);

      // AuthTokenStore.expire(): the session clears, then the expiry listeners run, in one call.
      act(() => {
        session = null;
        for (const listener of authListeners) listener();
        for (const listener of expiryListeners) listener();
      });

      expect(await screen.findByText('请先登录')).toBeInTheDocument();
      expect(loginRequestStore.getSnapshot()?.request).toEqual({
        title: '登录',
        subtitle: '登录后进入房间',
      });
      expect(exitRoomFlow).not.toHaveBeenCalled();
      // The expiry request went out first and the room page's request superseded it.
      expect(asked).toEqual(['会话已过期，请重新登录', '登录']);
    } finally {
      stopRecording();
      view.unmount();
      client.clear();
    }
  });
});
