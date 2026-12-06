/**
 * The dealt reveal card carries the 1024px portrait; every other surface (role introduction,
 * board preview) keeps the 512px one.
 */
import { AVALON_ROLES } from '@game-judge/game-engine/games/avalon/public';

import { getRevealCardPortrait } from '../../assets/revealArt';
import { getRolePortrait } from '../../assets/roleAvatars';
import { toAvalonIdentityReveal, toAvalonRoleIntro } from '../AvalonRoleCardAdapter';

describe('Avalon role card portraits', () => {
  it.each(AVALON_ROLES)(
    'deals %s its 1024px portrait and introduces it with the 512px one',
    (roleId) => {
      const { face } = toAvalonIdentityReveal(roleId);
      if (face.kind !== 'role') throw new Error(`Expected a role face for ${roleId}`);
      expect(face.portrait).toEqual(getRevealCardPortrait(roleId));
      expect(face.portrait.url).not.toBe(getRolePortrait(roleId).url);
      expect(toAvalonRoleIntro(roleId).face).toMatchObject({ portrait: getRolePortrait(roleId) });
    },
  );
});
