/**
 * The room offers a board strategy only for an exact preset: the entry opens that preset's guide,
 * and a board that differs from every preset (a custom board) has no strategy entry at all.
 */
import {
  findMatchingPresetName,
  getPresetBoard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  createWerewolfRoomMockFromState,
  mountWerewolfRoom,
  openRoomMenu,
  pressRoomMenuRow,
} from './harness';
import { createEngineGame } from './harness/engineGame';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

async function mountBoard(roles: PresetName | readonly RoleId[]) {
  const state = createEngineGame(roles).getGameState();
  return mountWerewolfRoom(createWerewolfRoomMockFromState(state, 0));
}

describe('Werewolf room board strategy', () => {
  // 猩红蜂舞 had no strategy entry before; 盗贼丘比特 deals bottom cards (14 cards, 12 seats).
  it.each<PresetName>(['预女猎白', '猩红蜂舞', '盗贼丘比特'])(
    'opens the strategy of the exact preset %s',
    async (presetName) => {
      const view = await mountBoard(presetName);
      await pressRoomMenuRow(view, '攻略');
      expect(await view.findByRole('dialog', { name: `${presetName} · 攻略` })).toBeVisible();
    },
  );

  it('offers no strategy for a board that matches no preset', async () => {
    const presetRoles = getPresetBoard('预女猎白').roles;
    const villagerSlot = presetRoles.indexOf('villager');
    const customRoles = presetRoles.map((role, index) => (index === villagerSlot ? 'guard' : role));
    expect(findMatchingPresetName(customRoles)).toBeNull();

    const view = await mountBoard(customRoles);
    const menu = await openRoomMenu(view);
    expect(menu.queryByRole('button', { name: '攻略' })).not.toBeInTheDocument();
    expect(menu.getByRole('button', { name: '玩法' })).toBeVisible();
  });
});
