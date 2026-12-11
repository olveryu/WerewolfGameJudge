/**
 * The room offers a board strategy only for an exact preset: the entry opens that preset's guide,
 * and a board that differs from every preset (a custom board) has no strategy entry at all.
 */
import {
  findMatchingPresetName,
  GameStatus,
  getPlayerCount,
  getPresetBoard,
  type PresetName,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { within } from '@testing-library/react';

import { roomMenuSection } from '@/test-utils/roomMenu';
import { TESTIDS } from '@/testids';

import { actorStep, click, mountRoomFor, openRoomMenu, pressLookupKey } from './harness';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

/** A room configured with `templateRoles`, seated before dealing unless `status` says otherwise. */
function mountBoard(templateRoles: readonly RoleId[], status: GameStatus = GameStatus.Seated) {
  return mountRoomFor({
    ...actorStep('seerCheck', 'seer', 0),
    numberOfPlayers: getPlayerCount(templateRoles),
    gameStateOverrides: { status, templateRoles: [...templateRoles] },
  });
}

describe('Werewolf room board strategy', () => {
  // 猩红蜂舞 had no strategy entry before; 盗贼丘比特 deals bottom cards (14 cards, 12 seats).
  it.each<PresetName>(['预女猎白', '猩红蜂舞', '盗贼丘比特'])(
    'opens the strategy of the exact preset %s',
    async (presetName) => {
      const view = await mountBoard(getPresetBoard(presetName).roles);
      // Before dealing the strategy stands beside the guide in the action zone's lookup bar.
      await pressLookupKey(view, '攻略');
      expect(await view.findByRole('dialog', { name: `${presetName} · 攻略` })).toBeVisible();
    },
  );

  it('returns the strategy to the menu’s manual, after the guide, once the round has dealt', async () => {
    const view = await mountBoard(getPresetBoard('预女猎白').roles, GameStatus.Ongoing);
    const lookups = within(view.getByTestId(TESTIDS.roomActionZoneLookups));
    expect(lookups.queryByRole('button', { name: '攻略' })).not.toBeInTheDocument();
    const menu = await openRoomMenu(view);
    const manual = within(roomMenuSection(menu, '手册'));
    expect(
      manual
        .getAllByRole('button')
        .map((row) => row.textContent)
        .slice(0, 2),
    ).toEqual(['玩法', '攻略']);
    await click(manual.getByRole('button', { name: '攻略' }));
    expect(await view.findByRole('dialog', { name: '预女猎白 · 攻略' })).toBeVisible();
  });

  it('offers no strategy for a board that matches no preset', async () => {
    const presetRoles = getPresetBoard('预女猎白').roles;
    const villagerSlot = presetRoles.indexOf('villager');
    const customRoles = presetRoles.map((role, index) => (index === villagerSlot ? 'guard' : role));
    expect(findMatchingPresetName(customRoles)).toBeNull();

    const view = await mountBoard(customRoles);
    // Before dealing the guide is a lookup of the action zone, not a menu row.
    expect(
      within(view.getByTestId(TESTIDS.roomActionZoneLookups)).getByRole('button', { name: '玩法' }),
    ).toBeVisible();
    const lookups = within(view.getByTestId(TESTIDS.roomActionZoneLookups));
    expect(lookups.queryByRole('button', { name: '攻略' })).not.toBeInTheDocument();
    const menu = await openRoomMenu(view);
    expect(menu.queryByRole('button', { name: '攻略' })).not.toBeInTheDocument();
    expect(menu.queryByRole('button', { name: '玩法' })).not.toBeInTheDocument();
  });
});
