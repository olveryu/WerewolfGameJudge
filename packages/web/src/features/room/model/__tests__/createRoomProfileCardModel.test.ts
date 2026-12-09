import type { SubmitKey } from '@/components/keyPress';

import type { RoomProfileSelection } from '../../controllers/useRoomProfileController';
import { createRoomProfileCardModel } from '../createRoomProfileCardModel';
import type { RoomCapabilities } from '../RoomCapabilities';

const KICK_KEY: SubmitKey = { key: 'kick-seat', label: '移出', action: () => Promise.resolve() };
const LEAVE_KEY: SubmitKey = { key: 'leave-seat', label: '离座', action: () => Promise.resolve() };

const OTHER: RoomProfileSelection = {
  target: { seat: 2, occupant: { kind: 'human', userId: 'guest' }, rosterName: '客人' },
  isSelf: false,
  seatActionKey: 'room-profile-kick',
  kickKey: KICK_KEY,
  leaveKey: null,
};
const SELF: RoomProfileSelection = {
  target: { seat: 0, occupant: { kind: 'human', userId: 'me' }, rosterName: '我' },
  isSelf: true,
  seatActionKey: 'room-profile-leave',
  kickKey: null,
  leaveKey: LEAVE_KEY,
};

function makeCapabilities(kickAllowed: boolean, leaveAllowed: boolean) {
  const kick = vi.fn();
  const capabilities: Pick<RoomCapabilities, 'canKickSeat' | 'canLeaveSeat'> = {
    canKickSeat: kickAllowed
      ? { isAllowed: true, execute: kick }
      : { isAllowed: false, reason: '只有房主可以移出玩家' },
    canLeaveSeat: leaveAllowed
      ? { isAllowed: true, execute: vi.fn() }
      : { isAllowed: false, reason: '当前阶段不能离座' },
  };
  return { capabilities, kick };
}

const onClose = () => undefined;
const onLeaveSeat = () => undefined;

describe('createRoomProfileCardModel', () => {
  it('keeps the selection key, so the room group draws it under its own key', () => {
    const { capabilities } = makeCapabilities(true, true);
    const model = createRoomProfileCardModel({
      selection: OTHER,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.kickKey).toMatchObject({ key: 'kick-seat', label: '移出' });
    expect(model?.seatActionKey).toBe('room-profile-kick');
  });

  it('keeps the selection key’s question, so the card’s press still asks before it kicks', () => {
    const { capabilities } = makeCapabilities(true, true);
    const ask = vi.fn();
    const model = createRoomProfileCardModel({
      selection: { ...OTHER, kickKey: { ...KICK_KEY, ask } },
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.kickKey?.ask).toBe(ask);
  });

  it('returns null when no profile is open', () => {
    const { capabilities } = makeCapabilities(true, true);
    expect(
      createRoomProfileCardModel({ selection: null, capabilities, onClose, onLeaveSeat }),
    ).toBeNull();
  });

  it('exposes kick (executing the target seat) for another player when allowed', async () => {
    const { capabilities, kick } = makeCapabilities(true, true);
    const model = createRoomProfileCardModel({
      selection: OTHER,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.isSelf).toBe(false);
    expect(model?.leaveKey).toBeNull();
    await model?.kickKey?.action();
    expect(kick).toHaveBeenCalledWith(2);
  });

  it('hides kick for another player when the capability denies it', () => {
    const { capabilities } = makeCapabilities(false, true);
    const model = createRoomProfileCardModel({
      selection: OTHER,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.kickKey).toBeNull();
  });

  it('exposes leave (and never kick) for the viewer when allowed', async () => {
    const { capabilities } = makeCapabilities(true, true);
    const model = createRoomProfileCardModel({
      selection: SELF,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.kickKey).toBeNull();
    const leave = vi.fn();
    const withLeave = createRoomProfileCardModel({
      selection: SELF,
      capabilities,
      onClose,
      onLeaveSeat: leave,
    });
    expect(withLeave?.leaveKey).toMatchObject({ key: 'leave-seat', label: '离座' });
    await withLeave?.leaveKey?.action();
    expect(leave).toHaveBeenCalledOnce();
  });

  it('hides leave for the viewer when the capability denies it', () => {
    const { capabilities } = makeCapabilities(true, false);
    const model = createRoomProfileCardModel({
      selection: SELF,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(model?.leaveKey).toBeNull();
  });

  it('does not expose numbered-seat actions for a seatless profile', () => {
    const { capabilities } = makeCapabilities(true, true);
    for (const isSelf of [true, false]) {
      const model = createRoomProfileCardModel({
        selection: {
          target: {
            seat: null,
            occupant: { kind: 'human', userId: 'player' },
            rosterName: '玩家',
          },
          isSelf,
          seatActionKey: null,
          kickKey: null,
          leaveKey: null,
        },
        capabilities,
        onClose,
      });
      expect(model?.kickKey).toBeNull();
      expect(model?.leaveKey).toBeNull();
      expect(model?.seatActionKey).toBeNull();
    }
  });

  it('keeps the seat action key after a snapshot removes its submit key', () => {
    const { capabilities } = makeCapabilities(true, true);
    const model = createRoomProfileCardModel({
      selection: { ...SELF, leaveKey: null },
      capabilities,
      onClose,
      onLeaveSeat,
    });

    expect(model?.leaveKey).toBeNull();
    expect(model?.seatActionKey).toBe('room-profile-leave');
  });

  it('passes gameDetails through and defaults it to null', () => {
    const { capabilities } = makeCapabilities(true, true);
    const withDetails = createRoomProfileCardModel({
      selection: SELF,
      capabilities,
      onClose,
      onLeaveSeat,
      gameDetails: { title: '狼人杀战绩', statsUserId: 'me', countLabel: '本游戏局数' },
    });
    expect(withDetails?.gameDetails).toEqual({
      title: '狼人杀战绩',
      statsUserId: 'me',
      countLabel: '本游戏局数',
    });
    const without = createRoomProfileCardModel({
      selection: SELF,
      capabilities,
      onClose,
      onLeaveSeat,
    });
    expect(without?.gameDetails).toBeNull();
    expect(without?.onClose).toBe(onClose);
    expect(without?.target).toBe(SELF.target);
  });
});
