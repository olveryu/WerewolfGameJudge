/**
 * The adapter separates the matching identity (id, the real role) from the presented identity
 * (displayId). A disguised role's card face must never leak the real role, while the public
 * pool (showRealIdentity) keeps real names.
 */
import {
  getAllRoleIds,
  getRoleStructuredDescription,
  getWerewolfShownRoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  ROLE_DESCRIPTION_LABELS,
  ROLE_DESCRIPTION_ORDER,
  type RoleDescriptionKey,
} from '@/features/room/model/roleDescriptionFields';
import { getRevealCardPortrait } from '@/games/werewolf/assets/revealArt';
import { getRolePortrait } from '@/games/werewolf/assets/roleAvatars';

import {
  toWerewolfDescriptionFields,
  toWerewolfIdentityReveal,
  toWerewolfRoleIntro,
} from '../WerewolfRoleCardAdapter';

function factionOf(intro: ReturnType<typeof toWerewolfRoleIntro>): string | undefined {
  if (intro.face.kind !== 'role') throw new Error('Expected a role face');
  const row = intro.face.details[0];
  return row?.kind === 'text' && typeof row.value === 'string' ? row.value : undefined;
}

describe('toWerewolfRoleIntro display identity', () => {
  it.each(['mirrorSeer', 'drunkSeer'] as const)(
    'presents %s as the seer, the faction and scene included',
    (roleId) => {
      const intro = toWerewolfRoleIntro(roleId, false);
      expect(intro).toEqual(toWerewolfRoleIntro('seer', false));
      expect(intro.displayId).toBe('seer');
      expect(intro.role.name).toBe('预言家');
      expect(JSON.stringify(intro)).not.toContain(roleId);
    },
  );

  it("shows the real identity in the judge's view, its own faction and scene", () => {
    const intro = toWerewolfRoleIntro('mirrorSeer', true);
    expect(intro.displayId).toBe('mirrorSeer');
    expect(intro.role.name).toBe('灯影预言家');
    expect(factionOf(intro)).toBe('好人阵营');
    expect(intro.background.assetId).toBe('villager');
  });

  it('labels a dual seer on its own reveal', () => {
    expect(toWerewolfIdentityReveal('seer', 2).role.name).toBe('2号预言家');
    expect(toWerewolfIdentityReveal('mirrorSeer', 1).role.name).toBe('1号预言家');
  });

  it("introduces a role with the own reveal's face and its scene", () => {
    const intro = toWerewolfRoleIntro('wolf', false);
    const reveal = toWerewolfIdentityReveal('wolf', undefined);
    expect(intro.role).toEqual(reveal.role);
    // The same face, with the 512px portrait (the reveal card alone ships the 1024px set).
    expect(intro.face).toEqual({ ...reveal.face, portrait: getRolePortrait('wolf') });
    expect(intro.background).toEqual(reveal.art.background);
  });
});

describe('toWerewolfIdentityReveal disguise', () => {
  it.each(['mirrorSeer', 'drunkSeer'] as const)(
    'hands the reveal exactly what the seer gets for %s',
    (roleId) => {
      const reveal = toWerewolfIdentityReveal(roleId, undefined);
      expect(reveal).toEqual(toWerewolfIdentityReveal('seer', undefined));
      expect(JSON.stringify(reveal)).not.toContain(roleId);
    },
  );
});

describe('toWerewolfIdentityReveal portrait', () => {
  it("deals every role its shown identity's 1024px portrait; the introduction keeps 512px", () => {
    for (const roleId of getAllRoleIds()) {
      const shownId = getWerewolfShownRoleId(roleId);
      const { face } = toWerewolfIdentityReveal(roleId, undefined);
      if (face.kind !== 'role') throw new Error(`Expected a role face for ${roleId}`);
      expect(face.portrait).toEqual(getRevealCardPortrait(shownId));
      expect(face.portrait.url).not.toBe(getRolePortrait(shownId).url);
      expect(toWerewolfRoleIntro(roleId, false).face).toMatchObject({
        portrait: getRolePortrait(shownId),
      });
    }
  });
});

describe('toWerewolfDescriptionFields', () => {
  it('renders every non-empty engine section once, in the shared section order', () => {
    for (const roleId of getAllRoleIds()) {
      // Widened to the shared table's keys: werewolf has no 首夜信息 section, so that key reads empty.
      const sections: Readonly<Partial<Record<RoleDescriptionKey, string>>> =
        getRoleStructuredDescription(roleId);
      const expected = ROLE_DESCRIPTION_ORDER.flatMap((key) => {
        const content = sections[key];
        return content === undefined || content.length === 0
          ? []
          : [{ label: ROLE_DESCRIPTION_LABELS[key], content }];
      });
      expect(
        toWerewolfDescriptionFields(roleId).map(({ label, content }) => ({ label, content })),
      ).toEqual(expected);
    }
  });
});
