import {
  AVALON_BOARDS,
  AVALON_PLAYER_COUNTS,
  AVALON_ROLES,
} from '@game-judge/game-engine/games/avalon/public';

import { getBoardRolePortraits, getRoleAvatar, getRolePortrait } from '../roleAvatars';

describe('Avalon public-board portraits', () => {
  it.each(AVALON_PLAYER_COUNTS)('warms only the %i-player board, once per portrait', (count) => {
    expect(getBoardRolePortraits(count)).toEqual(
      [...new Set(AVALON_BOARDS[count])].map(getRoleAvatar),
    );
  });

  it('changes the candidates with the public configuration, before any deal', () => {
    expect(getBoardRolePortraits(5)).not.toContain(getRoleAvatar('oberon'));
    expect(getBoardRolePortraits(7)).toContain(getRoleAvatar('oberon'));
  });

  it('rejects an unsupported board size', () => {
    expect(() => getBoardRolePortraits(4)).toThrow('Invalid Avalon player count');
  });
});

describe('Avalon step portraits', () => {
  // Evil reveal shows each evil viewer as their own role; Merlin and Percival show themselves.
  it.each(['assassin', 'morgana', 'mordred', 'minion', 'merlin', 'percival'] as const)(
    'resolves %s, a role a night step can show as',
    (roleId) => {
      expect(getRolePortrait(roleId)).toEqual({
        gameType: 'avalon',
        roleId,
        url: getRoleAvatar(roleId),
      });
    },
  );

  it('resolves every Avalon role', () => {
    for (const roleId of AVALON_ROLES)
      expect(getRolePortrait(roleId).url).toBe(getRoleAvatar(roleId));
  });

  it('fails fast for an id no role has', () => {
    expect(() => getRolePortrait('notARole')).toThrow('[FAIL-FAST] Unknown Avalon role');
  });
});
