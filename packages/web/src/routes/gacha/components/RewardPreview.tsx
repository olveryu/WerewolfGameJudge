import './RewardPreview.css';

import type { RewardType } from '@game-judge/game-engine/product/rewards';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import { RewardStill, stillRewardOf } from '@/features/product/components/RewardStill';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';

interface RewardPreviewProps {
  rewardType: RewardType;
  rewardId: string;
  /** Edge length in px. */
  size: number;
  productUi: ClientProductUi;
  /** The preview's image loading; a grid cell after the first screen loads lazily (`collectionCellLoading`). */
  loading?: 'lazy';
}

/** A square preview of a reward, as it looks when equipped; stage-drawn rewards show a still. */
export function RewardPreview({
  rewardType,
  rewardId,
  size,
  productUi,
  loading,
}: RewardPreviewProps) {
  const body = (() => {
    switch (rewardType) {
      case 'avatar':
        return (
          <Avatar
            userId={rewardId}
            avatarUrl={makeBuiltinAvatarUrl(rewardId)}
            size="fill"
            loading={loading}
          />
        );
      case 'nameStyle':
        return (
          <span className="reward-preview-surface">
            <NameStyleText styleId={rewardId}>
              {getRewardDisplayName(productUi, rewardType, rewardId)}
            </NameStyleText>
          </span>
        );
      default:
        return <RewardStill reward={stillRewardOf(rewardType, rewardId)} loading={loading} />;
    }
  })();
  return (
    <span className="reward-preview" style={{ '--reward-preview-size': `${size}px` }}>
      {body}
    </span>
  );
}
