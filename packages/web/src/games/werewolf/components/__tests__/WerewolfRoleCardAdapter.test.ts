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
  toRevealRoleData,
  toWerewolfDescriptionFields,
  toWerewolfIdentityReveal,
} from '../WerewolfRoleCardAdapter';

describe('toRevealRoleData display identity', () => {
  it('presents mirrorSeer as the seer while keeping the real id for matching', () => {
    const data = toRevealRoleData('mirrorSeer');
    expect(data.id).toBe('mirrorSeer');
    expect(data.displayId).toBe('seer');
    expect(data.name).toBe('预言家');
    expect(data.alignment).toBe('god');
  });

  it('presents drunkSeer as the seer too', () => {
    const data = toRevealRoleData('drunkSeer');
    expect(data.id).toBe('drunkSeer');
    expect(data.displayId).toBe('seer');
    expect(data.name).toBe('预言家');
  });

  it('shows the real identity for the public pool', () => {
    const data = toRevealRoleData('mirrorSeer', { showRealIdentity: true });
    expect(data.id).toBe('mirrorSeer');
    expect(data.displayId).toBe('mirrorSeer');
    expect(data.name).toBe('灯影预言家');
    expect(data.alignment).toBe('villager');
  });

  it('labels a dual seer without changing its presented identity', () => {
    const data = toRevealRoleData('seer', { seerLabel: 2 });
    expect(data.name).toBe('2号预言家');
    expect(data.displayId).toBe('seer');
  });

  it('keeps displayId equal to id for undisguised roles', () => {
    const data = toRevealRoleData('wolf');
    expect(data.id).toBe('wolf');
    expect(data.displayId).toBe('wolf');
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
      expect(toRevealRoleData(roleId).portrait).toEqual(getRolePortrait(shownId));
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
