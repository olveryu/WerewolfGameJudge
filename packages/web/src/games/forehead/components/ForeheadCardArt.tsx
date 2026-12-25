/** A card's picture. The word beside it names the card, so the picture is never read out. */
import './ForeheadCardArt.css';

import { useState } from 'react';

import { FOREHEAD_PENALTY_ART, getForeheadCardArt } from '@/games/forehead/model/cardArt';
import { platformEnvironment } from '@/platform/env/PlatformEnvironment';
import { assetLog } from '@/utils/logger';
import IconImageOutline from '~icons/ion/image-outline';

export function ForeheadCardArt({
  cardId,
  loading,
}: {
  readonly cardId: string;
  readonly loading?: 'lazy';
}) {
  const url = getForeheadCardArt(cardId);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === url) {
    // Same box as the picture; the card stays playable by its word.
    return (
      <span className="forehead-card-art" data-missing aria-hidden="true">
        <IconImageOutline />
      </span>
    );
  }
  return (
    <img
      className="forehead-card-art"
      src={url}
      alt=""
      crossOrigin="anonymous"
      loading={loading}
      draggable={false}
      onError={() => {
        // The log never names the card: it may be someone's hidden identity.
        assetLog.warn('Forehead card picture failed to load', {
          loading: loading ?? 'eager',
          online: platformEnvironment.getSnapshot().online,
        });
        setFailedUrl(url);
      }}
    />
  );
}

/** A 🍅 count: the picture and the number to the eye, a full phrase to a screen reader. */
export function ForeheadPenalty({ count }: { readonly count: number }) {
  return (
    <span className="forehead-penalty">
      <img
        className="forehead-penalty-mark"
        src={FOREHEAD_PENALTY_ART}
        alt=""
        crossOrigin="anonymous"
        draggable={false}
      />
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">{`累计惩罚 ${count} 次`}</span>
    </span>
  );
}
