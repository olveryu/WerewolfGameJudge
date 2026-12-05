import { act, renderHook, waitFor } from '@testing-library/react';
import type { MockedFunction } from 'vitest';

import { RoomOperationConflictError } from '@/features/room/controllers/roomOperationConflict';
import { useRoomProfileController } from '@/features/room/controllers/useRoomProfileController';
import type { RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
} from '@/test-utils/roomCommand';
import { showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

vi.mock('@/utils/errorPipeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/errorPipeline')>()),
  handleError: vi.fn(),
}));

const mockHandleError = handleError as MockedFunction<typeof handleError>;
const mockShowErrorToast = showErrorToast as MockedFunction<typeof showErrorToast>;
const mockShowNoticeToast = showNoticeToast as MockedFunction<typeof showNoticeToast>;
const state = testRoomState('werewolf');
type Outcome = DispatchOutcome<typeof state>;

const otherPlayer: RoomProfileTarget = {
  seat: 4,
  occupant: { kind: 'human', userId: 'user-other' },
  rosterName: '其他玩家',
};
const thirdPlayer: RoomProfileTarget = {
  seat: 5,
  occupant: { kind: 'human', userId: 'user-third' },
  rosterName: '第三位玩家',
};
const self: RoomProfileTarget = {
  seat: 7,
  occupant: { kind: 'human', userId: 'user-self' },
  rosterName: '本人',
};

/** A command that stays in flight until the test settles it. */
function deferredCommand() {
  let settle!: (outcome: Outcome) => void;
  let fail!: (error: unknown) => void;
  const command = vi.fn(
    () =>
      new Promise<Outcome>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      }),
  );
  return {
    command,
    settle: (outcome: Outcome) => settle(outcome),
    fail: (error: unknown) => fail(error),
  };
}

function renderController(params: {
  readonly kickSeat?: (seat: number) => Promise<Outcome>;
  readonly leaveSeat?: () => Promise<Outcome>;
}) {
  const kickSeat = params.kickSeat ?? (async () => successfulRoomCommand(state, 'kick-unused'));
  const leaveSeat = params.leaveSeat ?? (async () => successfulRoomCommand(state, 'leave-unused'));
  return renderHook(() => useRoomProfileController({ myUserId: 'user-self', kickSeat, leaveSeat }));
}

describe('useRoomProfileController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the card open while leave is in flight and closes it once the leave lands', async () => {
    const leave = deferredCommand();
    const { result } = renderController({ leaveSeat: leave.command });

    act(() => result.current.open(self));
    expect(result.current.selection).toMatchObject({ isSelf: true, pendingCommand: null });

    act(() => result.current.leaveSelf());
    expect(result.current.selection).toMatchObject({ target: self, pendingCommand: 'leave' });
    await waitFor(() => expect(leave.command).toHaveBeenCalledTimes(1));

    await act(async () => leave.settle(successfulRoomCommand(state, 'leave-self')));
    expect(result.current.selection).toBeNull();
  });

  it('keeps the card open while kick is in flight and closes it once the kick lands', async () => {
    const kick = deferredCommand();
    const { result } = renderController({ kickSeat: kick.command });

    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(4));
    expect(result.current.selection).toMatchObject({
      target: otherPlayer,
      isSelf: false,
      pendingCommand: 'kick',
    });
    await waitFor(() => expect(kick.command).toHaveBeenCalledWith(4));

    await act(async () => kick.settle(successfulRoomCommand(state, 'kick-other')));
    expect(result.current.selection).toBeNull();
  });

  it('makes another card unreachable while a command is in flight (the card holds)', async () => {
    const kick = deferredCommand();
    const { result } = renderController({ kickSeat: kick.command });
    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(4));
    await waitFor(() => expect(kick.command).toHaveBeenCalledTimes(1));

    // The card is held open, so opening, closing or pressing again is a programming error now.
    const { open, close, kick: kickAgain } = result.current;
    expect(() => open(thirdPlayer)).toThrow(
      'Cannot open profile for seat 5 while the controller is submitting (seat 4)',
    );
    expect(() => close()).toThrow('Cannot close a room profile while the controller is submitting');
    expect(() => kickAgain(4)).toThrow(RoomOperationConflictError);
    expect(() => kickAgain(4)).toThrow(
      'Room operation "移出" (actionKey kick) is in progress while requesting "移出"',
    );

    await act(async () => kick.settle(successfulRoomCommand(state, 'kick-done')));
    expect(kick.command).toHaveBeenCalledTimes(1);
    act(() => result.current.open(thirdPlayer));
    expect(result.current.selection?.target).toBe(thirdPlayer);
  });

  it('keeps the card open for a retry and reports an authoritative rejection as a notice', async () => {
    const kickSeat = vi.fn(async () => rejectedRoomCommand<typeof state>('not_host', 'kick-1'));
    const { result } = renderController({ kickSeat });

    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(4));
    await waitFor(() => expect(result.current.selection?.pendingCommand).toBeNull());
    expect(result.current.selection?.target).toBe(otherPlayer);
    expect(mockShowNoticeToast).toHaveBeenCalledWith('移出失败', expect.any(String));
    expect(mockShowErrorToast).not.toHaveBeenCalled();

    act(() => result.current.kick(4));
    expect(result.current.selection?.pendingCommand).toBe('kick');
    await waitFor(() => expect(kickSeat).toHaveBeenCalledTimes(2));
  });

  it('keeps the card open and reports a thrown command as an error', async () => {
    const leave = deferredCommand();
    const { result } = renderController({ leaveSeat: leave.command });

    act(() => result.current.open(self));
    act(() => result.current.leaveSelf());
    await waitFor(() => expect(leave.command).toHaveBeenCalledTimes(1));
    await act(async () => leave.fail(new Error('link broke')));

    expect(result.current.selection).toMatchObject({ target: self, pendingCommand: null });
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'link broke' }),
      expect.objectContaining({ label: '离座' }),
    );
    act(() => result.current.close());
    expect(result.current.selection).toBeNull();
  });

  it('fails fast when an action does not match the selected profile', () => {
    const { result } = renderController({});

    act(() => result.current.open(otherPlayer));
    expect(() => result.current.kick(2)).toThrow('does not match kick seat');
    expect(() => result.current.leaveSelf()).toThrow('is not the current user');
    expect(result.current.selection?.pendingCommand).toBeNull();
  });

  it('fails fast on closing or acting with no card open', () => {
    const { result } = renderController({});
    expect(() => result.current.close()).toThrow('while the controller is idle');
    expect(() => result.current.kick(4)).toThrow('when none is open');
    expect(() => result.current.leaveSelf()).toThrow('when none is open');
  });

  it('opens a seatless human profile without permitting numbered-seat operations', () => {
    const { result } = renderHook(() => useRoomProfileController({ myUserId: 'user-self' }));
    act(() =>
      result.current.open({
        seat: null,
        occupant: { kind: 'human', userId: 'user-self' },
        rosterName: '本人',
      }),
    );
    expect(result.current.selection?.isSelf).toBe(true);
    expect(() => result.current.leaveSelf()).toThrow('Cannot leave a numbered seat');
    expect(() => result.current.kick(0)).toThrow('does not match kick seat');
  });
});
