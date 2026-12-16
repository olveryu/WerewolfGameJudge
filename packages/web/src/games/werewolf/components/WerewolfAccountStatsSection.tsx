/** Werewolf statistics extension rendered on the account settings screen. */
import { getRoleDisplayName, isValidRoleId } from '@game-judge/game-engine/games/werewolf/public';

import { CAMP_LABEL } from './CampDistributionBar';
import { WerewolfProfileDetails } from './WerewolfProfileDetails';

export const werewolfMatchResult = {
  role(id: string) {
    if (!isValidRoleId(id)) throw new Error('Unknown Werewolf role');
    return getRoleDisplayName(id);
  },
  teams: CAMP_LABEL,
};

/** Camp distribution of the signed-in user's werewolf games. */
export function WerewolfAccountStatsSection({ userId }: { readonly userId: string }) {
  return <WerewolfProfileDetails userId={userId} />;
}
