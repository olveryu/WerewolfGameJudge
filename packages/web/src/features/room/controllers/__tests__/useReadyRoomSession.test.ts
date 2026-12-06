/**
 * useReadyRoomSession: fails fast outside an authenticated ready session,
 * exposes the authoritative state, and binds the single-flight submit to
 * the session's dispatch with the caller's controlled seat.
 */
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { act, renderHook } from '@testing-library/react';

import { IDLE_KEY_GROUP_FLIGHT } from '@/components/keyPress';
import type { User } from '@/contexts/AuthContext';
import { useAuthContext } from '@/contexts/AuthContext';
import {
  createFakeRoomLink,
  enteringLinkSnapshot,
  readyLinkSnapshot,
  testIdentity,
} from '@/test-utils/linkSnapshot';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { showNoticeToast } from '@/utils/alertPresets';

import { useReadyRoomSession } from '../useReadyRoomSession';

vi.mock('@/contexts/AuthContext', () => ({ useAuthContext: vi.fn() }));
vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

type TestState = BaseGameState<'avalon'>;
type TestCommand = { readonly type: 'avalon.noop' };

const state: TestState = {
  gameType: 'avalon',
  roomCode: '1234',
  hostUserId: 'host',
};
const user: User = {
  id: 'host',
  email: null,
  displayName: 'Host',
  avatarUrl: null,
  customAvatarUrl: null,
  avatarFrame: null,
  seatFlair: null,
  nameStyle: null,
  equippedEffect: null,
  seatAnimation: null,
  isAnonymous: true,
};
const ready = readyLinkSnapshot<TestState>(testIdentity('avalon'), {
  gameType: 'avalon',
  revision: 7,
  state,
});
const failureMessage = () => '测试失败文案';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAuthContext).mockReturnValue({ user } as ReturnType<typeof useAuthContext>);
});

describe('useReadyRoomSession', () => {
  it('exposes the ready state, revision and user', () => {
    const link = createFakeRoomLink<TestState, TestCommand>(ready);
    const { result } = renderHook(() => useReadyRoomSession(link, failureMessage));
    expect(result.current.state).toBe(state);
    expect(result.current.revision).toBe(7);
    expect(result.current.user).toBe(user);
    expect(result.current.commands.flight).toEqual(IDLE_KEY_GROUP_FLIGHT);
  });

  it('fails fast when the session is not ready', () => {
    const link = createFakeRoomLink<TestState, TestCommand>(
      enteringLinkSnapshot<TestState>(testIdentity('avalon')),
    );
    expect(() => renderHook(() => useReadyRoomSession(link, failureMessage))).toThrow(
      '[FAIL-FAST] Room session is not ready: entering',
    );
  });

  it('fails fast without an authenticated user', () => {
    vi.mocked(useAuthContext).mockReturnValue({ user: null } as ReturnType<typeof useAuthContext>);
    const link = createFakeRoomLink<TestState, TestCommand>(ready);
    expect(() => renderHook(() => useReadyRoomSession(link, failureMessage))).toThrow(
      '[FAIL-FAST] Room session requires an authenticated user',
    );
  });

  it('submits through the session with the controlled seat and reports the outcome', async () => {
    const link = createFakeRoomLink<TestState, TestCommand>(ready, async () =>
      successfulRoomCommand(state, 'c1'),
    );
    const { result } = renderHook(() => useReadyRoomSession(link, failureMessage));
    let ok = false;
    await act(async () => {
      ok = await result.current.submit(
        '测试',
        { type: 'avalon.noop' },
        { controlledSeat: 3, actionKey: null },
      );
    });
    expect(ok).toBe(true);
    expect(link.dispatch).toHaveBeenCalledWith(
      { type: 'avalon.noop' },
      { controlledSeat: 3, label: '测试', durable: false },
    );

    link.dispatch.mockImplementation(async () => rejectedRoomCommand('nope', 'c2'));
    await act(async () => {
      ok = await result.current.submit('测试', { type: 'avalon.noop' }, { actionKey: null });
    });
    expect(ok).toBe(false);
    expect(link.dispatch).toHaveBeenLastCalledWith(
      { type: 'avalon.noop' },
      { controlledSeat: null, label: '测试', durable: false },
    );
    expect(showNoticeToast).toHaveBeenCalledWith('测试失败', '测试失败文案');
  });
});
