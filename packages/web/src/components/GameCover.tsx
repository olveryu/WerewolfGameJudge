import './GameCover.css';

import { useState } from 'react';

import type { OptionMedia } from '@/components/Select';
import { assetLog } from '@/utils/logger';

/**
 * A game's cover: its key art, or its icon on the game's cover fill when it has no art or the art
 * fails to load (logged with the URL). Decorative (`alt=""`): the game's name is always written
 * beside it. The caller's class sizes it; `priority` marks the page's largest first paint, the
 * one cover fetched at high priority.
 */
export function GameCover({
  media,
  className,
  priority = false,
}: {
  readonly media: OptionMedia;
  readonly className: string;
  readonly priority?: boolean;
}) {
  const { src, Icon, fill } = media;
  // The failure belongs to one URL, so a cover that switches games retries its new image.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (src === undefined || src === failedSrc) {
    return (
      <span
        className={`game-cover ${className}`}
        data-icon
        aria-hidden="true"
        style={{ '--game-cover-fill': fill }}
      >
        <Icon aria-hidden />
      </span>
    );
  }
  return (
    <img
      crossOrigin="anonymous"
      className={`game-cover ${className}`}
      src={src}
      alt=""
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      onError={() => {
        assetLog.warn('Game cover failed to load; showing its icon', { url: src });
        setFailedSrc(src);
      }}
    />
  );
}
