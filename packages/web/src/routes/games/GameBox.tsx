import './GameBox.css';

import { GameCover } from '@/components/GameCover';
import { Pressable } from '@/components/Pressable';
import type { OptionMedia } from '@/components/Select';
import type { GameHomeTier } from '@/games/model/GameHome';
import type { ResponsiveImage } from '@/utils/corsImage';
import { assetLog } from '@/utils/logger';

/**
 * Where a box stands, which sets its depth, its proportions and its plate: the entry page's two
 * boxes, the main games' first box, the main games' half-width boxes, the mini games' boxes.
 */
export type GameBoxSize = 'entry' | 'hero' | 'half' | 'small';

/**
 * What is printed on the box: a game's cover (its icon on its fill when it has no art or the art
 * fails, GameCover), or a tier's entry art, shown at the width the page lays it out at.
 */
export type GameBoxArt =
  | { readonly kind: 'cover'; readonly media: OptionMedia }
  | { readonly kind: 'entry'; readonly image: ResponsiveImage; readonly tier: GameHomeTier };

/**
 * The art behind the box's side and top faces: the same image as the front (the same candidate
 * of a responsive image, so it is one download), darkened and lightened by the faces' gradients.
 * These faces come before the front in the document, so their request is the one the browser sends:
 * they carry the front's priority, or a high-priority front would ride a default-priority request.
 */
function DepthArt({ art, priority }: { readonly art: GameBoxArt; readonly priority: boolean }) {
  const fetchPriority = priority ? 'high' : undefined;
  if (art.kind === 'entry') {
    const { image } = art;
    return (
      <img
        crossOrigin="anonymous"
        src={image.src}
        srcSet={image.srcSet}
        sizes={image.sizes}
        alt=""
        decoding="async"
        fetchPriority={fetchPriority}
      />
    );
  }
  const { src } = art.media;
  // A game without art gets plain faces in its cover fill (GameBox.css).
  if (src === undefined) return null;
  return (
    <img crossOrigin="anonymous" src={src} alt="" decoding="async" fetchPriority={fetchPriority} />
  );
}

function FrontArt({ art, priority }: { readonly art: GameBoxArt; readonly priority: boolean }) {
  if (art.kind === 'cover') {
    return <GameCover media={art.media} className="game-box-cover" priority={priority} />;
  }
  const { image, tier } = art;
  return (
    <img
      crossOrigin="anonymous"
      className="game-box-cover"
      src={image.src}
      srcSet={image.srcSet}
      sizes={image.sizes}
      alt=""
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      data-focus={tier}
      onError={() =>
        assetLog.error('Game picker entry art failed to load', { tier, url: image.src })
      }
    />
  );
}

/**
 * One board-game box on the game picker's cabinet: the art on its front, a side face (with the
 * name printed up the spine on the larger boxes) and a top face drawn from the same art, and a
 * paper title plate. The whole box is one key (press.css sinks it onto its shelf). Screen readers
 * hear the plate once: the faces are decoration, and an entry box says its count with its name.
 */
export function GameBox({
  size,
  name,
  count,
  art,
  priority = false,
  fill = false,
  testId,
  onSelect,
}: {
  readonly size: GameBoxSize;
  readonly name: string;
  /** How many games the box opens (an entry box), written after the name. */
  readonly count?: number;
  readonly art: GameBoxArt;
  /** The page's largest first paint: the one image fetched at high priority. */
  readonly priority?: boolean;
  /** Fills its shelf's height (the entry page's boxes fill the first screen). */
  readonly fill?: boolean;
  readonly testId: string;
  readonly onSelect: () => void;
}) {
  const countLabel = count === undefined ? undefined : `${count} 款`;
  const fillColor = art.kind === 'cover' ? art.media.fill : undefined;
  return (
    <Pressable
      pressFeedback="face"
      {...(fill ? { fill: true } : { fullWidth: true })}
      aria-label={countLabel === undefined ? undefined : `${name}，${countLabel}`}
      data-testid={testId}
      onClick={onSelect}
    >
      <span
        className="game-box"
        data-size={size}
        style={{
          '--game-box-plate-chars': Array.from(name).length,
          '--game-box-fill': fillColor,
        }}
      >
        <span className="game-box-top" aria-hidden="true">
          <DepthArt art={art} priority={priority} />
        </span>
        <span className="game-box-side" aria-hidden="true">
          <DepthArt art={art} priority={priority} />
          <span className="game-box-spine">{name}</span>
        </span>
        <span className="game-box-front">
          <FrontArt art={art} priority={priority} />
          <span className="game-box-plate">
            <span className="game-box-name">{name}</span>
            {countLabel !== undefined && <span className="game-box-count">{countLabel}</span>}
          </span>
        </span>
      </span>
    </Pressable>
  );
}
