import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { OptionMedia } from '@/components/Select';
import { log } from '@/utils/logger';

const coverLog = log.extend('MatchHistory');

/**
 * A game's cover in the match history (a card without role art, a detail banner, the empty
 * history): decorative (`alt=""`), the game's name is always written beside it. A game without
 * art draws its icon on its cover fill; a failed load is logged and leaves the box to its frame.
 */
export function MatchGameCover({
  gameType,
  media,
  className,
}: {
  readonly gameType: GameType;
  readonly media: OptionMedia;
  readonly className: string;
}) {
  if (media.src === undefined) {
    return (
      <span className={className} data-icon style={{ '--match-cover-fill': media.fill }}>
        <media.Icon aria-hidden />
      </span>
    );
  }
  return (
    <img
      className={className}
      src={media.src}
      alt=""
      decoding="async"
      onError={() => coverLog.error('Game cover failed to load', { gameType, url: media.src })}
    />
  );
}
