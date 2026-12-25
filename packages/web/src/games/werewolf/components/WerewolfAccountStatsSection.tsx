/** Werewolf statistics extension rendered on the account settings screen. */
import { getRoleDisplayName, isValidRoleId } from '@game-judge/game-engine/games/werewolf/public';

import type { MatchResult } from '@/games/model/MatchResult';

import { getRolePortrait } from '../assets/roleAvatars';
import { CAMP_LABEL } from './CampDistributionBar';
import { WerewolfProfileDetails } from './WerewolfProfileDetails';

export const werewolfMatchResult = {
  role(id: string) {
    if (!isValidRoleId(id)) throw new Error(`[FAIL-FAST] Unknown Werewolf role: ${id}`);
    return getRoleDisplayName(id);
  },
  portrait: getRolePortrait,
  teams: {
    wolf: { label: CAMP_LABEL.wolf, tone: 'wolf' },
    god: { label: CAMP_LABEL.god, tone: 'god' },
    villager: { label: CAMP_LABEL.villager, tone: 'villager' },
    third: { label: CAMP_LABEL.third, tone: 'third' },
  },
} as const satisfies MatchResult;

/** Camp distribution of the signed-in user's werewolf games. */
export function WerewolfAccountStatsSection({ userId }: { readonly userId: string }) {
  return <WerewolfProfileDetails userId={userId} compact={false} />;
}
