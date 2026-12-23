/** Contract tests for game-neutral setup-room capability policy. */

import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  createViewProfilesCapability,
  type RoomProfileTarget,
  type RoomSetupCapabilitiesInput,
} from '../RoomCapabilities';

function createInput(
  overrides: Partial<RoomSetupCapabilitiesInput> = {},
): RoomSetupCapabilitiesInput {
  return {
    isSetup: true,
    isHost: true,
    supportsBots: true,
    mySeat: null,
    hasOccupiedSeats: true,
    isRoomFull: false,
    requestTakeSeat: vi.fn(),
    requestMoveSeat: vi.fn(),
    leaveSeat: vi.fn(),
    kickSeat: vi.fn(),
    clearSeats: vi.fn(),
    fillBots: vi.fn(),
    configureGame: vi.fn(),
    shareRoom: vi.fn(),
    ...overrides,
  };
}

describe('createRoomSetupCapabilities', () => {
  it('allows an unseated host to operate an occupied setup room', () => {
    const capabilities = createRoomSetupCapabilities(createInput());

    expect(capabilities.canTakeSeat.isAllowed).toBe(true);
    expect(capabilities.canMoveSeat.isAllowed).toBe(false);
    expect(capabilities.canLeaveSeat.isAllowed).toBe(false);
    expect(capabilities.canKickSeat.isAllowed).toBe(true);
    expect(capabilities.canClearSeats.isAllowed).toBe(true);
    expect(capabilities.canFillBots.isAllowed).toBe(true);
    expect(capabilities.canConfigureGame.isAllowed).toBe(true);
    expect(capabilities.canShareRoom.isAllowed).toBe(true);
  });

  it('keeps seated-player actions while hiding fill for a full room', () => {
    const capabilities = createRoomSetupCapabilities(createInput({ mySeat: 0, isRoomFull: true }));

    expect(capabilities.canTakeSeat.isAllowed).toBe(false);
    expect(capabilities.canMoveSeat.isAllowed).toBe(true);
    expect(capabilities.canLeaveSeat.isAllowed).toBe(true);
    expect(capabilities.canFillBots.isAllowed).toBe(false);
    expect(capabilities.canClearSeats.isAllowed).toBe(true);
  });

  it('keeps player and sharing actions independent of host authority', () => {
    const capabilities = createRoomSetupCapabilities(createInput({ isHost: false }));

    expect(capabilities.canTakeSeat.isAllowed).toBe(true);
    expect(capabilities.canKickSeat.isAllowed).toBe(false);
    expect(capabilities.canClearSeats.isAllowed).toBe(false);
    expect(capabilities.canFillBots.isAllowed).toBe(false);
    expect(capabilities.canConfigureGame.isAllowed).toBe(false);
    expect(capabilities.canShareRoom.isAllowed).toBe(true);
  });

  it('locks every setup mutation and room sharing outside setup', () => {
    const capabilities = createRoomSetupCapabilities(createInput({ isSetup: false, mySeat: 0 }));

    expect(capabilities.canTakeSeat.isAllowed).toBe(false);
    expect(capabilities.canMoveSeat.isAllowed).toBe(false);
    expect(capabilities.canLeaveSeat.isAllowed).toBe(false);
    expect(capabilities.canKickSeat.isAllowed).toBe(false);
    expect(capabilities.canClearSeats.isAllowed).toBe(false);
    expect(capabilities.canFillBots.isAllowed).toBe(false);
    expect(capabilities.canConfigureGame.isAllowed).toBe(false);
    expect(capabilities.canShareRoom.isAllowed).toBe(false);
  });

  it('opens only the removal outside setup, only to the host, for a game with its own command', () => {
    const outside = { isSetup: false, mySeat: 0, canRemoveOutsideLobby: true } as const;
    const host = createRoomSetupCapabilities(createInput(outside));
    expect(host.canKickSeat.isAllowed).toBe(true);
    expect(host.canClearSeats.isAllowed).toBe(false);
    expect(host.canLeaveSeat.isAllowed).toBe(false);
    expect(host.canMoveSeat.isAllowed).toBe(false);

    const player = createRoomSetupCapabilities(createInput({ ...outside, isHost: false }));
    expect(player.canKickSeat.isAllowed).toBe(false);
  });
});

describe('createBotTakeoverCapability', () => {
  it('allows the host and routes execute to the given takeOver', () => {
    const takeOver = vi.fn();
    const capability = createBotTakeoverCapability(true, takeOver);
    expect(capability.isAllowed).toBe(true);
    if (capability.isAllowed) capability.execute(4);
    expect(takeOver).toHaveBeenCalledWith(4);
  });

  it('denies non-hosts with the shared reason', () => {
    const capability = createBotTakeoverCapability(false, vi.fn());
    expect(capability).toEqual({ isAllowed: false, reason: '只有房主可以接管机器人' });
  });
});

describe('createViewProfilesCapability', () => {
  it('allows viewing with the supplied opener when the game phase permits it', () => {
    const openProfile = vi.fn();
    const capability = createViewProfilesCapability(true, openProfile);
    const target: RoomProfileTarget = {
      seat: 1,
      occupant: { kind: 'human', userId: 'user-1' },
      rosterName: '甲',
    };

    expect(capability.isAllowed).toBe(true);
    if (capability.isAllowed) capability.execute(target);
    expect(openProfile).toHaveBeenCalledWith(target);
  });

  it('denies viewing with the shared copy when the game phase forbids it', () => {
    const capability = createViewProfilesCapability(false, vi.fn());

    expect(capability).toEqual({ isAllowed: false, reason: '游戏进行中不能查看玩家资料' });
  });
});
