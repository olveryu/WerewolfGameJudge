/**
 * Role avatar resolution: every role in the spec must resolve to a defined avatar asset — the
 * role card and the pictorial night review draw a portrait for every role, so a missing entry
 * would render a broken image instead of failing loudly anywhere else.
 */
import {
  getAllRoleIds,
  getWerewolfBoardPortraitRoleIds,
} from '@game-judge/game-engine/games/werewolf/public';

import { getBoardRolePortraits, getRoleAvatar, getRolePortrait } from '../roleAvatars';

describe('getRoleAvatar', () => {
  it('resolves an avatar for every role in the spec', () => {
    for (const key of getAllRoleIds()) {
      expect(getRoleAvatar(key)).toMatch(/\.webp$/);
    }
  });

  describe('getBoardRolePortraits', () => {
    it('only includes the public board and deduplicates repeated roles', () => {
      expect(getBoardRolePortraits(['wolf', 'seer', 'wolf', 'villager'])).toEqual(
        (['wolf', 'seer', 'villager'] as const).map(getRoleAvatar),
      );
    });

    it.each(['mirrorSeer', 'drunkSeer'] as const)(
      'also warms the displayed identity of %s',
      (roleId) => {
        expect(getBoardRolePortraits([roleId])).toEqual([
          getRoleAvatar(roleId),
          getRoleAvatar('seer'),
        ]);
      },
    );
  });

  describe('getRolePortrait', () => {
    it('resolves every role a night step or the board can show as', () => {
      // The board set of every role is each raw id plus the id it is shown as.
      for (const roleId of getWerewolfBoardPortraitRoleIds(getAllRoleIds())) {
        expect(getRolePortrait(roleId)).toEqual({
          gameType: 'werewolf',
          roleId,
          url: getRoleAvatar(roleId),
        });
      }
    });

    it('fails fast for an id no role has', () => {
      expect(() => getRolePortrait('notARole')).toThrow('[FAIL-FAST] Unknown werewolf role');
    });
  });

  it('warms the wolf portrait for the wolves’ attack on a board without a plain wolf', () => {
    expect(getBoardRolePortraits(['nightmare', 'seer'])).toContain(getRoleAvatar('wolf'));
  });
});
