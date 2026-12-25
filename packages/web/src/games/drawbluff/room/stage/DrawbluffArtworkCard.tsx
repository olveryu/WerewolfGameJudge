import type { ReactNode } from 'react';

import { DrawingArtistCaption } from '@/features/drawing/components/DrawingArtistCaption';
import { DrawingReactionEffects } from '@/features/drawing/components/DrawingReactionEffects';
import type { DrawingReaction } from '@/features/drawing/model/drawingReactions';
import { TESTIDS } from '@/testids';

import { DrawbluffPictureFrame, type DrawbluffPictureState } from './DrawbluffPictureFrame';

/** Who sends a reaction, named in its flying effect. */
export interface DrawbluffReactionSeat {
  readonly seat: number;
  readonly displayName: string;
}

/** What the reaction effects play over a picture: this picture's reactions and their senders. */
export interface DrawbluffReactionScene {
  /** Keys the effects to the picture, so a new picture starts with no effect in flight. */
  readonly pictureNumber: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawingReaction>>;
  readonly seats: readonly DrawbluffReactionSeat[];
}

/**
 * The picture being guessed, shared by the answer and vote screens: the artist caption (null for
 * the artist's own view) and the picture filling the room the body leaves, reactions playing
 * over it.
 */
export function DrawbluffArtworkCard({
  layout = 'vote',
  caption,
  picture,
  alt,
  reactions,
}: {
  readonly layout?: 'answer' | 'vote';
  readonly caption: {
    readonly seat: number;
    readonly displayName: string;
    readonly trailing: ReactNode | null;
  } | null;
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  readonly reactions: DrawbluffReactionScene;
}) {
  const artist = caption !== null && (
    <DrawingArtistCaption
      seat={caption.seat}
      displayName={caption.displayName}
      suffix="的画"
      trailing={caption.trailing}
    />
  );
  return (
    <div
      className="drawbluff-artwork-card"
      data-layout={layout}
      data-testid={TESTIDS.drawbluffArtworkCard}
    >
      {layout === 'answer' && artist}
      <div className="drawbluff-artwork-frame">
        <DrawbluffPictureFrame picture={picture} alt={alt} size="md" />
        <DrawingReactionEffects
          key={reactions.pictureNumber}
          reactionsBySeat={reactions.reactionsBySeat}
          seats={reactions.seats}
        />
      </div>
      {layout === 'vote' && artist}
    </div>
  );
}
