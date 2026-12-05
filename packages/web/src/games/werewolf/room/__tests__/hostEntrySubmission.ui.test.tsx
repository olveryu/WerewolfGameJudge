/** A host command issued from the menu reports its submission on its own row. */

import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { act } from '@testing-library/react';

import type { WerewolfDispatchOutcome } from '@/games/werewolf/room/__tests__/harness';
import {
  click,
  createWerewolfRoomMock,
  mountWerewolfRoom,
  openRoomMenu,
  recordAlerts,
  RoomScreenTestHarness,
} from '@/games/werewolf/room/__tests__/harness';
import { TEST_USER_ID } from '@/games/werewolf/room/__tests__/harness/testAuthContext';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

describe('Werewolf host entry submission', () => {
  it('spins the menu row while filling bots and restores it after a failed delivery', async () => {
    const harness = new RoomScreenTestHarness();
    const detachAlerts = recordAlerts(harness);
    let settle: ((outcome: WerewolfDispatchOutcome) => void) | null = null;
    try {
      const mock = createWerewolfRoomMock({
        schemaId: 'seerCheck',
        currentActionRole: 'seer',
        myRole: 'villager',
        mySeat: 0,
        numberOfPlayers: 4,
        isHost: true,
        gameStateOverrides: {
          status: GameStatus.Unseated,
          players: { 0: { seat: 0, role: null } },
          roster: { 0: { seat: 0, userId: TEST_USER_ID, profile: { displayName: 'P1' } } },
        },
        hookOverrides: {
          dispatchCommand: () =>
            new Promise((resolve) => {
              settle = resolve;
            }),
        },
      });
      const screen = await mountWerewolfRoom(mock);

      await click((await openRoomMenu(screen)).getByTestId(TESTIDS.roomFillBotsButton));
      // The confirmation resolves only once the held delivery settles.
      const confirmation = harness.startPressingButton('确定');
      expect(mock.dispatch).toHaveBeenCalledWith({ type: 'room.seat.fillBots' }, expect.anything());

      const row = (await openRoomMenu(screen)).getByTestId(TESTIDS.roomFillBotsButton);
      expect(row).toHaveAttribute('aria-busy', 'true');
      expect(row).toHaveAttribute('aria-disabled', 'true');
      await click(row);
      expect(mock.dispatch).toHaveBeenCalledOnce();

      await act(async () => {
        settle?.({ kind: 'undelivered', commandId: 'fill-bots', cause: 'network' });
        await confirmation;
      });
      const restored = screen.getByTestId(TESTIDS.roomFillBotsButton);
      // The shared key draws an idle row with no busy state at all (Pressable / keyPress).
      expect(restored).not.toHaveAttribute('aria-busy');
      expect(restored).not.toHaveAttribute('aria-disabled');
      expect(restored).toBeEnabled();
    } finally {
      detachAlerts();
    }
  });
});
