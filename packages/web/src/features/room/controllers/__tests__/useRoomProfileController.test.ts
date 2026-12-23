import { act, renderHook, waitFor } from '@testing-library/react';
import type { MockedFunction } from 'vitest';

import { type KeyGroup, resolveSubmitKey } from '@/components/keyGroup';
import { KeyLook } from '@/components/keyPress';
import { confirmAction } from '@/features/room/confirm';
import { useRoomCommandSubmission } from '@/features/room/controllers/useRoomCommandSubmission';
import {
  type RoomProfileSelection,
  type RoomSeatRemoval,
  useRoomProfileController,
} from '@/features/room/controllers/useRoomProfileController';
import type { RoomProfileTarget } from '@/features/room/model/RoomCapabilities';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { testKeyGroup } from '@/test-utils/keyGroup';
import {
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
} from '@/test-utils/roomCommand';
import { dismissAlert } from '@/utils/alert';
import { showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { handleError } from '@/utils/errorPipeline';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
}));

vi.mock('@/features/room/confirm', () => ({ confirmAction: vi.fn() }));

vi.mock('@/utils/alert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alert')>()),
  dismissAlert: vi.fn(),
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
  readonly seatRemoval?: () => RoomSeatRemoval<typeof state> | null;
}) {
  const kickSeat = params.kickSeat ?? (async () => successfulRoomCommand(state, 'kick-unused'));
  const leaveSeat = params.leaveSeat ?? (async () => successfulRoomCommand(state, 'leave-unused'));
  return renderHook(() => {
    // The room's own single-flight submission: the card's seat actions are its keys.
    const submission = useRoomCommandSubmission<typeof state>(() => '操作失败');
    const controller = useRoomProfileController({
      myUserId: 'user-self',
      submission,
      kickSeat,
      seatRemoval: params.seatRemoval?.() ?? null,
      leaveSeat,
    });
    return { ...controller, commands: submission.commands };
  });
}

/** Whether the card holds: one of its own seat keys is busy in the room's group (as the card reads it). */
function isHeld(current: {
  readonly selection: RoomProfileSelection | null;
  readonly commands: KeyGroup;
}) {
  const { selection, commands } = current;
  if (selection === null) return false;
  return commands.holds(selection.seatActionKey === null ? [] : [selection.seatActionKey]);
}

describe('useRoomProfileController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the card open while leave is in flight and closes it once the leave lands', async () => {
    const leave = deferredCommand();
    const { result } = renderController({ leaveSeat: leave.command });

    act(() => result.current.open(self));
    expect(result.current.selection).toMatchObject({
      isSelf: true,
      seatActionKey: 'room-profile-leave',
      kickKey: null,
    });
    expect(isHeld(result.current)).toBe(false);

    act(() => result.current.leaveSelf());
    expect(result.current.selection).toMatchObject({ target: self });
    expect(isHeld(result.current)).toBe(true);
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
      seatActionKey: 'room-profile-kick',
      leaveKey: null,
    });
    expect(isHeld(result.current)).toBe(true);
    await waitFor(() => expect(kick.command).toHaveBeenCalledWith(4));

    await act(async () => kick.settle(successfulRoomCommand(state, 'kick-other')));
    expect(result.current.selection).toBeNull();
  });

  it('asks before the kick key’s press removes the player, and kicks only once it is confirmed', async () => {
    const kick = deferredCommand();
    const { result } = renderController({ kickSeat: kick.command });
    act(() => result.current.open(otherPlayer));
    const kickKey = result.current.selection?.kickKey;
    if (kickKey === null || kickKey === undefined) throw new Error('expected a kick key');

    const press = resolveSubmitKey(result.current.commands, kickKey).onClick;
    if (press === undefined) throw new Error('expected the kick key to be pressable');
    act(() => press());
    expect(confirmAction).toHaveBeenCalledTimes(1);
    const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
    if (confirmation === undefined) throw new Error('expected a kick confirmation');
    expect(confirmation).toMatchObject({
      label: '将5号移出座位？',
      tone: 'danger',
      confirmText: '移出座位',
    });
    // Not confirmed (dismissed): nothing is in flight and no command was sent.
    expect(isHeld(result.current)).toBe(false);
    expect(kick.command).not.toHaveBeenCalled();

    act(() => confirmation.onConfirm());
    await waitFor(() => expect(kick.command).toHaveBeenCalledWith(4));
    expect(isHeld(result.current)).toBe(true);
    await act(async () => kick.settle(successfulRoomCommand(state, 'kick-confirmed')));
    expect(result.current.selection).toBeNull();
  });

  it('makes another card unreachable while a command is in flight (the card holds)', async () => {
    const kick = deferredCommand();
    const { result } = renderController({ kickSeat: kick.command });
    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(4));
    await waitFor(() => expect(kick.command).toHaveBeenCalledTimes(1));

    // The card is held open, so opening or closing now is a programming error.
    const { open, close } = result.current;
    expect(() => open(thirdPlayer)).toThrow(
      'Cannot open profile for seat 5 while the controller is open (seat 4)',
    );
    expect(() => close()).toThrow('Cannot close a room profile while its seat action is in flight');

    await act(async () => kick.settle(successfulRoomCommand(state, 'kick-done')));
    expect(kick.command).toHaveBeenCalledTimes(1);
    act(() => result.current.open(thirdPlayer));
    expect(result.current.selection?.target).toBe(thirdPlayer);
  });

  it('holds the card’s key while another room command runs', async () => {
    const commands = testKeyGroup({ inFlight: true, pendingKey: 'other-command' });
    const { result } = renderHook(() =>
      useRoomProfileController({
        myUserId: 'user-self',
        submission: { commands, submit: vi.fn() },
        kickSeat: vi.fn(),
      }),
    );
    act(() => result.current.open(otherPlayer));
    const kickKey = result.current.selection?.kickKey;
    if (kickKey === null || kickKey === undefined) throw new Error('expected a kick key');
    expect(commands.lookOf(kickKey.key)).toBe(KeyLook.held);
    expect(isHeld({ selection: result.current.selection, commands })).toBe(false);
  });

  it('keeps the card open for a retry and reports an authoritative rejection as a notice', async () => {
    const kickSeat = vi.fn(async () => rejectedRoomCommand<typeof state>('not_host', 'kick-1'));
    const { result } = renderController({ kickSeat });

    act(() => result.current.open(otherPlayer));
    act(() => result.current.kick(4));
    await waitFor(() => expect(isHeld(result.current)).toBe(false));
    expect(result.current.selection?.target).toBe(otherPlayer);
    expect(mockShowNoticeToast).toHaveBeenCalledWith('移出失败', expect.any(String));
    expect(mockShowErrorToast).not.toHaveBeenCalled();

    act(() => result.current.kick(4));
    expect(isHeld(result.current)).toBe(true);
    await waitFor(() => expect(kickSeat).toHaveBeenCalledTimes(2));
  });

  it('keeps the card open and reports a thrown command as an error', async () => {
    const leave = deferredCommand();
    const { result } = renderController({ leaveSeat: leave.command });

    act(() => result.current.open(self));
    act(() => result.current.leaveSelf());
    await waitFor(() => expect(leave.command).toHaveBeenCalledTimes(1));
    await act(async () => leave.fail(new Error('link broke')));

    expect(result.current.selection).toMatchObject({ target: self });
    expect(isHeld(result.current)).toBe(false);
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
    expect(isHeld(result.current)).toBe(false);
  });

  it('fails fast on closing or acting with no card open', () => {
    const { result } = renderController({});
    expect(() => result.current.close()).toThrow('while the controller is idle');
    expect(() => result.current.kick(4)).toThrow('when none is open');
    expect(() => result.current.leaveSelf()).toThrow('when none is open');
  });

  it('opens a seatless human profile without permitting numbered-seat operations', () => {
    const { result } = renderController({});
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

  describe('with the game’s own removal', () => {
    /** The kick key's press, as the card makes it. */
    function pressKick(current: {
      readonly selection: RoomProfileSelection | null;
      readonly commands: KeyGroup;
    }) {
      const kickKey = current.selection?.kickKey;
      if (kickKey === null || kickKey === undefined) throw new Error('expected a removal key');
      const press = resolveSubmitKey(current.commands, kickKey).onClick;
      if (press === undefined) throw new Error('expected the removal key to be pressable');
      act(() => press());
    }

    it('asks with the player, the seat and the consequence, and sends the game’s command', async () => {
      const removal = deferredCommand();
      const kick = deferredCommand();
      const { result } = renderController({
        kickSeat: kick.command,
        seatRemoval: () => (target) => ({
          subject: `1:${target.seat}`,
          consequence: '移出后转为旁观',
          execute: removal.command,
        }),
      });
      act(() => result.current.open(otherPlayer));
      pressKick(result.current);
      const confirmation = vi.mocked(confirmAction).mock.calls[0]?.[0];
      if (confirmation === undefined) throw new Error('expected a removal question');
      expect(confirmation).toMatchObject({
        label: '将5号「其他玩家」移出座位？',
        body: '移出后转为旁观',
        tone: 'danger',
        confirmText: '移出座位',
      });
      expect(removal.command).not.toHaveBeenCalled();

      act(() => confirmation.onConfirm());
      await waitFor(() => expect(removal.command).toHaveBeenCalledTimes(1));
      expect(isHeld(result.current)).toBe(true);
      await act(async () => removal.settle(successfulRoomCommand(state, 'removed')));
      expect(result.current.selection).toBeNull();
      expect(kick.command).not.toHaveBeenCalled();
    });

    it('takes the question back when the seat no longer holds the player asked about', () => {
      vi.mocked(confirmAction).mockImplementationOnce(({ onShown }) => onShown?.(7));
      let subject = '1:4:user-other';
      const { result, rerender } = renderController({
        seatRemoval: () => () => ({
          subject,
          consequence: '移出后转为旁观',
          execute: async () => successfulRoomCommand(state, 'unused'),
        }),
      });
      act(() => result.current.open(otherPlayer));
      pressKick(result.current);
      rerender();
      expect(dismissAlert).not.toHaveBeenCalled();
      subject = '1:4:user-third';
      rerender();
      expect(dismissAlert).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('offers no key where the game answers no removal, and none for oneself', () => {
      const none = renderController({ seatRemoval: () => () => null });
      act(() => none.result.current.open(otherPlayer));
      expect(none.result.current.selection?.kickKey).toBeNull();

      const any = renderController({
        seatRemoval: () => () => ({
          subject: 'any',
          consequence: '',
          execute: async () => successfulRoomCommand(state, 'unused'),
        }),
      });
      act(() => any.result.current.open(self));
      expect(any.result.current.selection?.kickKey).toBeNull();
    });
  });
});
