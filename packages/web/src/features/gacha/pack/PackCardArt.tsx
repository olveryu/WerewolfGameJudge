/**
 * A pack card's art window: every reward drawn in the DOM, so it turns with the card.
 * Avatars and name styles draw as they do everywhere; stage-drawn rewards show their still
 * (`rewardStills.ts`), a frame around the preview avatar the seat shows without one.
 */
import {
  FRAME_IDS,
  type FrameId,
  type RewardType,
  ROLE_REVEAL_EFFECT_IDS,
  type RoleRevealEffectId,
} from '@game-judge/game-engine/product/rewards';
import { Suspense, use } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { makeBuiltinAvatarUrl } from '@/components/avatar/avatarSources';
import { NameStyleText } from '@/components/nameStyles/NameStyleText';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { getRewardDisplayName } from '@/features/product/model/rewardDisplayName';
import { gachaLog } from '@/utils/logger';

import { getBakedRewardStillUrl, loadFrameStillUrl, loadPetStillUrl } from './rewardStills';

/** Built-in previews wear the wolf-paw default, as in `RewardPreview`. */
const PREVIEW_USER_ID = 'preview';

/** A drawn id is always in its catalog list; one that is not is a server/client mismatch. */
function catalogId<Id extends string>(ids: readonly Id[], id: string, what: string): Id {
  const found = ids.find((known) => known === id);
  if (found === undefined)
    throw new Error(`[FAIL-FAST] Drawn ${what} "${id}" is not in the catalog`);
  return found;
}

function logStillFailure(rewardType: RewardType, rewardId: string, url: string): void {
  gachaLog.warn('Reward still failed to load', { rewardType, rewardId, url });
}

function StillImage({
  url,
  rewardType,
  rewardId,
  className,
}: {
  readonly url: string;
  readonly rewardType: RewardType;
  readonly rewardId: string;
  readonly className: string;
}) {
  return (
    <img
      className={className}
      src={url}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => logStillFailure(rewardType, rewardId, url)}
    />
  );
}

function SvgStill({
  still,
  rewardType,
  rewardId,
  className,
}: {
  readonly still: Promise<string>;
  readonly rewardType: RewardType;
  readonly rewardId: string;
  readonly className: string;
}) {
  return (
    <StillImage
      url={use(still)}
      rewardType={rewardType}
      rewardId={rewardId}
      className={className}
    />
  );
}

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
          <Avatar userId={rewardId} avatarUrl={makeBuiltinAvatarUrl(rewardId)} size="fill" />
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
    case 'seatFlair':
    case 'seatAnimation':
      return (
        <span className="pack-card-art" data-art="baked">
          <StillImage
            className="pack-card-still"
            url={getBakedRewardStillUrl(rewardType, rewardId)}
            rewardType={rewardType}
            rewardId={rewardId}
          />
        </span>
      );
    case 'frame': {
      const frameId: FrameId = catalogId(FRAME_IDS, rewardId, 'frame');
      return (
        <span className="pack-card-art" data-art="frame">
          <span className="pack-card-framed">
            <Avatar userId={PREVIEW_USER_ID} avatarUrl={null} size="fill" />
          </span>
          <Suspense fallback={null}>
            <SvgStill
              className="pack-card-frame"
              still={loadFrameStillUrl(frameId)}
              rewardType={rewardType}
              rewardId={rewardId}
            />
          </Suspense>
        </span>
      );
    }
    case 'roleRevealEffect': {
      // Shown as its seat pet, the form the effect takes on the seat.
      const petId: RoleRevealEffectId = catalogId(ROLE_REVEAL_EFFECT_IDS, rewardId, 'effect');
      return (
        <span className="pack-card-art" data-art="pet">
          <Suspense fallback={null}>
            <SvgStill
              className="pack-card-still"
              still={loadPetStillUrl(petId)}
              rewardType={rewardType}
              rewardId={rewardId}
            />
          </Suspense>
        </span>
      );
    }
  }
}
