import type { ReactNode } from 'react';

import { DrawingFit } from '@/features/drawing/components/DrawingFit';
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

/** Effects belong to the picture, even when the viewer cannot send gifts. */
export function DrawbluffArtworkCard({
  gifts,
  picture,
  alt,
  reactions,
}: {
  readonly gifts: ReactNode;
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  readonly reactions: DrawbluffReactionScene;
}) {
  return (
    <div className="drawbluff-artwork-card" data-testid={TESTIDS.drawbluffArtworkCard}>
      <DrawingFit>
        <DrawbluffPictureFrame picture={picture} alt={alt} size="md" />
        <DrawingReactionEffects
          key={reactions.pictureNumber}
          reactionsBySeat={reactions.reactionsBySeat}
          seats={reactions.seats}
        />
      </DrawingFit>
      {gifts}
    </div>
  );
}
