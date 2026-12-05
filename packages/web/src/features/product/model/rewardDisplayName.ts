import type { RewardType } from '@game-judge/game-engine/product/rewards';

import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import {
  cosmeticName,
  FLAIR_NAMES,
  FRAME_NAMES,
  NAME_STYLE_NAMES,
  SEAT_ANIMATION_NAMES,
} from '@/features/product/model/cosmeticNames';

/** The display name of a drawn reward. */
export function getRewardDisplayName(
  productUi: ClientProductUi,
  rewardType: RewardType,
  rewardId: string,
): string {
  switch (rewardType) {
    case 'avatar':
      return productUi.getAvatarDisplayName(rewardId);
    case 'frame':
      return cosmeticName(FRAME_NAMES, rewardId);
    case 'seatFlair':
      return cosmeticName(FLAIR_NAMES, rewardId);
    case 'nameStyle':
      return cosmeticName(NAME_STYLE_NAMES, rewardId);
    case 'seatAnimation':
      return cosmeticName(SEAT_ANIMATION_NAMES, rewardId);
    case 'roleRevealEffect':
      return productUi.getRevealEffectPresentation(rewardId).label;
  }
}
