/**
 * The title long press asks for the admin password with a prompt that only asks and closes: the
 * verification runs on the title's own key, so a second long press while it runs is held.
 */
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { verifyAdminPassword } from '@/features/admin/services/adminAuth';
import { readAdminCredential } from '@/features/admin/services/adminCredentialStore';
import { showPrompt } from '@/utils/alert';
import { debugLogStore } from '@/utils/debugLogStore';

import { useRoomTitleActions } from '../useRoomTitleActions';

vi.mock('@/features/admin/services/adminAuth', () => ({ verifyAdminPassword: vi.fn() }));
vi.mock('@/features/admin/services/adminCredentialStore', () => ({
  readAdminCredential: vi.fn(() => null),
  writeAdminCredential: vi.fn(),
  clearAdminCredential: vi.fn(),
}));
vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  showPrompt: vi.fn(),
}));

const wrapper = ({ children }: { readonly children: ReactNode }) => (
  <MemoryRouter>{children}</MemoryRouter>
);

it('does not open the inspector in another room after a late verification', async () => {
  vi.mocked(readAdminCredential).mockReturnValueOnce('cached');
  const verified = Promise.resolve(true);
  vi.mocked(verifyAdminPassword).mockReturnValueOnce(verified);
  const { result, unmount } = renderHook(useRoomTitleActions, { wrapper });
  act(() => result.current.handleTitleLongPress());
  unmount();
  await verified;
  expect(debugLogStore.isVisible()).toBe(false);
  vi.clearAllMocks();
});

it('verifies the prompted password on the title key and holds a second long press meanwhile', async () => {
  let settle: (valid: boolean) => void = () => {
    throw new Error('the password has not been sent');
  };
  vi.mocked(verifyAdminPassword).mockReturnValueOnce(
    new Promise((resolve) => {
      settle = resolve;
    }),
  );
  const toggle = vi.spyOn(debugLogStore, 'toggleVisibility').mockImplementation(() => undefined);
  const { result } = renderHook(useRoomTitleActions, { wrapper });

  act(() => result.current.handleTitleLongPress());
  const prompt = vi.mocked(showPrompt).mock.calls[0]?.[1];
  if (prompt === undefined) throw new Error('The long press asked for no password');
  act(() => prompt.onConfirm('  secret  '));
  expect(verifyAdminPassword).toHaveBeenCalledWith('secret');

  act(() => result.current.handleTitleLongPress());
  expect(showPrompt).toHaveBeenCalledOnce();
  expect(readAdminCredential).toHaveBeenCalledOnce();
  expect(verifyAdminPassword).toHaveBeenCalledOnce();

  await act(async () => settle(true));
  expect(toggle).toHaveBeenCalledOnce();
});
