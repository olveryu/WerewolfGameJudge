/**
 * A stage-drawn reward as a still, in the DOM: the one way a surface shows a frame, seat flair,
 * seat entrance or seat pet without the shared Pixi stage. Pack cards use it because they tilt in
 * CSS 3D; collection grids use it because they scroll, and an image scrolls, clips and stacks
 * with its cell where a stage drawing over the page cannot. Live previews of the user's own look
 * (the appearance hero, the profile card) stay on the stage (`ResidentPreview`).
 *
 * Every still is a baked file (`rewardStills.ts`). The still's box is the avatar tile, as
 * `ResidentAvatarTile`'s is, so a host sizes it the same way; artwork past the tile (a frame's
 * overflow, a baked tile's margin) bleeds past the box. A seat pet has no tile: its box is the
 * pet's own artwork.
 */
import './RewardStill.css';

import type { RewardType } from '@game-judge/game-engine/product/rewards';

import { Avatar } from '@/components/avatar/Avatar';
import {
  BAKED_STILL_BLEED,
  type BakedRewardKind,
  getBakedRewardStillUrl,
} from '@/features/product/stills/rewardStills';
import { AVATAR_FRAME_OVERFLOW } from '@/scene/decoration';
import { log } from '@/utils/logger';

const stillLog = log.extend('RewardStill');

/** A stage-drawn reward, by the kind of still that shows it. */
export interface StillReward {
  readonly kind: BakedRewardKind;
  readonly id: string;
}

/** The reward types the stage draws (avatars and name styles draw as themselves). */
export type StageDrawnRewardType = Exclude<RewardType, 'avatar' | 'nameStyle'>;

/**
 * The still of a stage-drawn reward. A `roleRevealEffect` reward is a seat pet. An id with no
 * baked still (not in the catalog) fails fast when the still renders.
 */
export function stillRewardOf(rewardType: StageDrawnRewardType, rewardId: string): StillReward {
  switch (rewardType) {
    case 'frame':
    case 'seatFlair':
    case 'seatAnimation':
      return { kind: rewardType, id: rewardId };
    case 'roleRevealEffect':
      return { kind: 'pet', id: rewardId };
  }
}

/** The avatar a still shows a reward with. */
export interface StillAvatar {
  readonly userId: string;
  readonly avatarUrl: string | null;
}

/**
 * The wolf-paw default every reward preview wears: the avatar baked into the seat flair and
 * entrance stills (`RewardThumbBench`), and the one a frame goes around where no viewer's own
 * avatar is previewed.
 */
export const PREVIEW_STILL_AVATAR: StillAvatar = { userId: 'preview', avatarUrl: null };

interface RewardStillProps {
  readonly reward: StillReward;
  /**
   * The avatar a frame goes around (a baked tile carries its own preview avatar, a pet none):
   * the viewer's own where the grid previews their look.
   */
  readonly frameAvatar?: StillAvatar;
  /** `lazy` for a grid cell after the first screen (`collectionCellLoading`); eager otherwise. */
  readonly loading?: 'lazy';
}

/** How far each kind's artwork reaches past the still's box, per side, as a fraction of it. */
const STILL_BLEED: Readonly<Record<BakedRewardKind, number>> = {
  frame: AVATAR_FRAME_OVERFLOW,
  seatFlair: BAKED_STILL_BLEED,
  seatAnimation: BAKED_STILL_BLEED,
  pet: 0,
};

/**
 * The reward's still, filling its parent's box: a frame around `frameAvatar`, a seat flair or
 * entrance on its preview tile, or a seat pet's artwork. Images never take pointer events, so a
 * bleed over a neighbouring cell does not catch its taps.
 */
export function RewardStill({
  reward,
  frameAvatar = PREVIEW_STILL_AVATAR,
  loading,
}: RewardStillProps) {
  const url = getBakedRewardStillUrl(reward.kind, reward.id);
  return (
    <span
      className="reward-still"
      data-still={reward.kind}
      style={{ '--reward-still-bleed': String(STILL_BLEED[reward.kind]) }}
    >
      {reward.kind === 'frame' && (
        <span className="reward-still-avatar">
          <Avatar userId={frameAvatar.userId} avatarUrl={frameAvatar.avatarUrl} size="fill" />
        </span>
      )}
      <img
        crossOrigin="anonymous"
        className="reward-still-art"
        src={url}
        alt=""
        draggable={false}
        loading={loading}
        decoding="async"
        onError={() => {
          stillLog.warn('Reward still failed to load', { kind: reward.kind, id: reward.id, url });
        }}
      />
    </span>
  );
}
