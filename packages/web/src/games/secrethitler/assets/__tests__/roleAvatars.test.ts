import { describe, expect, it } from 'vitest';

import { getBoardRolePortraits, getRoleAvatar, getRolePortrait } from '../roleAvatars';

describe('Secret Hitler role portraits', () => {
  it('uses a distinct portrait for each public role and preloads all three', () => {
    const portraits = new Set([
      getRoleAvatar('liberal'),
      getRoleAvatar('fascist'),
      getRoleAvatar('hitler'),
    ]);
    expect(portraits.size).toBe(3);
    expect(getBoardRolePortraits()).toEqual([
      getRoleAvatar('liberal'),
      getRoleAvatar('fascist'),
      getRoleAvatar('hitler'),
    ]);
  });

  it('fails fast for an unknown role', () => {
    expect(() => getRoleAvatar('unknown')).toThrow('Missing Secret Hitler portrait');
  });
});

describe('Secret Hitler step portraits', () => {
  // Only fascists and Hitler take part in the first night's recognition.
  it.each(['fascist', 'hitler'] as const)(
    'resolves %s, the roles a night step can show as',
    (roleId) => {
      expect(getRolePortrait(roleId)).toEqual({
        gameType: 'secrethitler',
        roleId,
        url: getRoleAvatar(roleId),
      });
    },
  );

  it('fails fast for an unknown role', () => {
    expect(() => getRolePortrait('unknown')).toThrow('Missing Secret Hitler portrait');
  });
});
