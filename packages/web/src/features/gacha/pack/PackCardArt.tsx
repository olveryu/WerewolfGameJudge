/**
 * A pack card's art window: every reward drawn in the DOM, so it turns with the card.
 * Avatars and name styles draw as they do everywhere; stage-drawn rewards show their still
 * (`RewardStill`), a frame around the preview avatar (`PREVIEW_STILL_AVATAR`).
 */
import type { RewardType } from '@game-judge/game-engine/product/rewards';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { RewardStill, stillRewardOf } from '@/features/product/components/RewardStill';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';

interface PackCardArtProps {
  readonly rewardType: RewardType;
  readonly rewardId: string;
  readonly productUi: ClientProductUi;
}

/** What fills a card's art window; `data-art` tells the CSS how it sits there. */
export function PackCardArt({ rewardType, rewardId, productUi }: PackCardArtProps) {
  switch (rewardType) {
    case 'avatar':
      return (
        <span className="pack-card-art" data-art="avatar">
          <span className="pack-portrait">
            <Avatar userId={rewardId} avatarUrl={makeBuiltinAvatarUrl(rewardId)} size="fill" />
          </span>
        </span>
      );
    case 'nameStyle':
      return (
        <span className="pack-card-art" data-art="name">
          <NameStyleText styleId={rewardId}>
            {getRewardDisplayName(productUi, rewardType, rewardId)}
          </NameStyleText>
        </span>
      );
    default: {
      const still = stillRewardOf(rewardType, rewardId);
      return (
        <span className="pack-card-art" data-art={still.kind}>
          <RewardStill reward={still} />
        </span>
      );
    }
  }
}
