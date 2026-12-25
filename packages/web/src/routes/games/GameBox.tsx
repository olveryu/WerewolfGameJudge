import './GameBox.css';

import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import type { GameBoxImage, GameBoxSize } from '@/features/navigation/model/gamePicker';
import { assetLog } from '@/utils/logger';

/**
 * One board-game box on the game picker's cabinet: a rendered box (scripts/game-box/README.md),
 * its name printed once on the front, standing on its shelf at the width its shelf gives it
 * (GameCabinet.css). The whole box is one key (press.css sinks it onto its shelf and darkens
 * it); the picture is decoration and the key is named by the game, or an entry box by its tier
 * and how many games it opens.
 */
export function GameBox({
  size,
  name,
  count,
  image,
  priority = false,
  testId,
  onSelect,
}: {
  readonly size: GameBoxSize;
  readonly name: string;
  /** How many games the box opens (an entry box), said after the name. */
  readonly count?: number;
  readonly image: GameBoxImage;
  /** The page's largest first paint: the one image fetched at high priority. */
  readonly priority?: boolean;
  readonly testId: string;
  readonly onSelect: () => void;
}) {
  return (
    <Pressable
      pressFeedback="face"
      // An entry box fills its shelf's height (the entry page fills the first screen).
      {...(size === 'entry' ? { fill: true } : { fullWidth: true })}
      aria-label={count === undefined ? name : `${name}，${count} 款`}
      data-testid={testId}
      onClick={onSelect}
    >
      <span className="game-box" data-size={size}>
        <span className="game-box-picture">
          <img
            crossOrigin="anonymous"
            className="game-box-art"
            src={image.src}
            srcSet={image.srcSet}
            sizes={image.sizes}
            width={image.width}
            height={image.height}
            alt=""
            decoding="async"
            fetchPriority={priority ? 'high' : undefined}
            onError={(event) =>
              // The candidate the browser chose from srcset, not the 440 fallback in src.
              assetLog.error('Game box art failed to load', {
                name,
                url: event.currentTarget.currentSrc,
              })
            }
          />
        </span>
        {count !== undefined && (
          <span className="game-cabinet-label" aria-hidden>
            {name}
            <span className="picker-rule" />
            <span className="game-box-count">
              {`${count} 款`}
              <InkIcon name="next" />
            </span>
          </span>
        )}
      </span>
    </Pressable>
  );
}
