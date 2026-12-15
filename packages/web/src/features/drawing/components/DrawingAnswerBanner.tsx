import './DrawingAnswerBanner.css';

import type { ReactNode } from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { ExpandableImage } from '@/components/ExpandableImage';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import { TESTIDS } from '@/testids';

import type { DrawingReaction } from '../model/drawingReactions';
import { DrawingReactionEffects } from './DrawingReactionEffects';

/** A player named on the banner: avatar plus name. */
export interface DrawingAnswerBannerPerson {
  readonly seat: number;
  readonly displayName: string;
  readonly avatar: RoomRankingAvatar;
}

/**
 * Who got the answer, in the game's own terms: a count over the guessers (「2/3 人猜中」, the
 * game scores by how many) or the guessers by name (the game shows who fooled whom).
 */
export type DrawingAnswerBannerGuessed =
  | { readonly kind: 'tally'; readonly guessed: number; readonly guessers: number }
  | { readonly kind: 'named'; readonly people: readonly DrawingAnswerBannerPerson[] };

/** The reactions flying over the banner; `sceneKey` restarts them when the picture changes. */
export interface DrawingReactionScene {
  readonly sceneKey: number;
  readonly reactionsBySeat: Readonly<Record<number, DrawingReaction>>;
  readonly seats: readonly { readonly seat: number; readonly displayName: string }[];
}

function BannerFace({ avatar }: { readonly avatar: RoomRankingAvatar }) {
  return (
    <span className="drawing-answer-banner-face" aria-hidden="true">
      <Avatar userId={avatar.seed} avatarUrl={avatar.url} size="fill" />
    </span>
  );
}

/**
 * How the banner lays out its facts. Unset: on solid primary, the facts beside the thumbnail, for
 * an answer that is a word. `stamp`: a paper card for an answer that is a phrase: the label a stamp
 * on its top edge, the answer across the full width, then who drew it and who got it beside the
 * thumbnail as a polaroid hanging over the card's lower edge.
 */
export type DrawingAnswerBannerLayout = 'stamp';

/**
 * The answer of a drawing round, shared by every drawing game: the label, the answer, who drew it
 * and who got it, with a thumbnail of the drawing that opens fullscreen when there is an image to
 * open (`fullscreen`). The game draws the thumbnail itself (its own loading, expired and failed
 * states); reactions fly over the whole banner.
 */
export function DrawingAnswerBanner({
  label,
  answer,
  artist,
  guessed,
  thumbnail,
  fullscreen,
  reactions,
  layout,
}: {
  /** 「本轮答案」「真正的题目」. */
  readonly label: string;
  readonly answer: string;
  readonly artist: DrawingAnswerBannerPerson;
  readonly guessed: DrawingAnswerBannerGuessed;
  readonly thumbnail: ReactNode;
  /** The drawing as an image to open fullscreen; null while there is none (still drawing, failed). */
  readonly fullscreen: { readonly src: string; readonly alt: string } | null;
  readonly reactions: DrawingReactionScene;
  /** See `DrawingAnswerBannerLayout`. */
  readonly layout?: DrawingAnswerBannerLayout;
}) {
  if (
    guessed.kind === 'tally' &&
    (guessed.guessers < 1 || guessed.guessed < 0 || guessed.guessed > guessed.guessers)
  ) {
    throw new Error(
      `[FAIL-FAST] DrawingAnswerBanner: tally ${guessed.guessed}/${guessed.guessers}`,
    );
  }
  const stamp = layout === 'stamp';
  const facts =
    guessed.kind === 'tally' ? (
      <p className="drawing-answer-banner-by">
        <BannerFace avatar={artist.avatar} />
        <span>{artist.displayName} 画的 ·</span>
        <b>
          {guessed.guessed}/{guessed.guessers}
        </b>
        <span>人猜中</span>
      </p>
    ) : (
      <>
        <p className="drawing-answer-banner-by">
          <BannerFace avatar={artist.avatar} />
          {stamp ? (
            // Only the name gives way to a long one; 「画的」 stays whole.
            <>
              <span className="drawing-answer-banner-by-name">{artist.displayName}</span>
              <span>画的</span>
            </>
          ) : (
            <span>{artist.displayName} 画的</span>
          )}
        </p>
        {guessed.people.length > 0 && (
          <p className="drawing-answer-banner-guessed">
            <span className="drawing-answer-banner-guessed-label">猜中</span>
            {guessed.people.map((person) => (
              <span key={person.seat} className="drawing-answer-banner-person">
                <BannerFace avatar={person.avatar} />
                <span className="drawing-answer-banner-person-name">{person.displayName}</span>
              </span>
            ))}
          </p>
        )}
      </>
    );
  const thumb = (
    <span className="drawing-answer-banner-thumb">
      {fullscreen === null ? (
        thumbnail
      ) : (
        <ExpandableImage
          src={fullscreen.src}
          alt={fullscreen.alt}
          badge="small"
          testIds={{
            button: TESTIDS.drawingAnswerBannerPictureButton,
            preview: TESTIDS.drawingAnswerBannerFullscreenPreview,
            close: TESTIDS.drawingAnswerBannerFullscreenCloseButton,
          }}
        >
          {thumbnail}
        </ExpandableImage>
      )}
    </span>
  );
  return (
    <div
      className="drawing-answer-banner"
      data-layout={layout}
      role="group"
      aria-label={`${label}：${answer}`}
      data-testid={TESTIDS.drawingAnswerBanner}
    >
      {stamp ? (
        <>
          <div className="drawing-answer-banner-text">
            <span className="drawing-answer-banner-label">{label}</span>
            <span className="drawing-answer-banner-answer">{answer}</span>
          </div>
          <div className="drawing-answer-banner-meta">
            <div className="drawing-answer-banner-facts">{facts}</div>
            {thumb}
          </div>
        </>
      ) : (
        <>
          <div className="drawing-answer-banner-text">
            <span className="drawing-answer-banner-label">{label}</span>
            <span className="drawing-answer-banner-answer">{answer}</span>
            {facts}
          </div>
          {thumb}
        </>
      )}
      <DrawingReactionEffects
        key={reactions.sceneKey}
        reactionsBySeat={reactions.reactionsBySeat}
        seats={reactions.seats}
      />
    </div>
  );
}
