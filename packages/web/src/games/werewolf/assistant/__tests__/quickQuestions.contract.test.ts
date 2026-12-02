/**
 * quickQuestions.contract.test - the role questions cover exactly the roles a viewer is shown
 *
 * Every role a viewer can be shown has questions, so a new role is never silently skipped; a
 * disguised role (drunk seer, mirror seer: the viewer is shown the seer) has none, so no
 * question ever names a role the viewer does not know they hold.
 */
import {
  getAllRoleIds,
  getRoleCard,
  getWerewolfShownRoleId,
} from '@game-judge/game-engine/games/werewolf/public';

import { getWerewolfRoleQuestions } from '../quickQuestions';

const allRoleIds = getAllRoleIds();
const shownRoleIds = allRoleIds.filter((id) => getWerewolfShownRoleId(id) === id);
const disguisedRoleIds = allRoleIds.filter((id) => getWerewolfShownRoleId(id) !== id);

describe('werewolf role quick questions contract', () => {
  it('there are disguised roles to guard (drunk seer, mirror seer)', () => {
    expect(disguisedRoleIds).toEqual(expect.arrayContaining(['drunkSeer', 'mirrorSeer']));
  });

  it.each(shownRoleIds)('%s has role questions', (roleId) => {
    expect(getWerewolfRoleQuestions(roleId).length).toBeGreaterThan(0);
  });

  it.each(disguisedRoleIds)('%s has no role questions of its own', (roleId) => {
    expect(() => getWerewolfRoleQuestions(roleId)).toThrow(/no quick questions/);
  });

  it.each(disguisedRoleIds)("no shown role's questions name %s", (roleId) => {
    const name = getRoleCard(roleId).displayName;
    for (const shown of shownRoleIds) {
      for (const question of getWerewolfRoleQuestions(shown)) {
        expect(question).not.toContain(name);
      }
    }
  });
});
