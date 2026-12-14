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
 * The answer of a drawing round, shared by every drawing game: on solid primary, the label, the
 * answer, who drew it and who got it, beside a thumbnail of the drawing that opens fullscreen
 * when there is an image to open (`fullscreen`). The game draws the thumbnail itself (its own
 * loading, expired and failed states); reactions fly over the whole banner.
 */
export function DrawingAnswerBanner({
  label,
  answer,
  artist,
  guessed,
  thumbnail,
  fullscreen,
  reactions,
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
}) {
  if (
    guessed.kind === 'tally' &&
    (guessed.guessers < 1 || guessed.guessed < 0 || guessed.guessed > guessed.guessers)
  ) {
    throw new Error(
      `[FAIL-FAST] DrawingAnswerBanner: tally ${guessed.guessed}/${guessed.guessers}`,
    );
  }
  return (
    <div
      className="drawing-answer-banner"
      role="group"
      aria-label={`${label}：${answer}`}
      data-testid={TESTIDS.drawingAnswerBanner}
    >
      <div className="drawing-answer-banner-text">
        <span className="drawing-answer-banner-label">{label}</span>
        <span className="drawing-answer-banner-answer">{answer}</span>
        {guessed.kind === 'tally' ? (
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
              <span>{artist.displayName} 画的</span>
            </p>
            {guessed.people.length > 0 && (
              <p className="drawing-answer-banner-guessed">
                <span className="drawing-answer-banner-guessed-label">猜中</span>
                {guessed.people.map((person) => (
                  <span key={person.seat} className="drawing-answer-banner-person">
                    <BannerFace avatar={person.avatar} />
                    {person.displayName}
                  </span>
                ))}
              </p>
            )}
          </>
        )}
      </div>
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
      <DrawingReactionEffects
        key={reactions.sceneKey}
        reactionsBySeat={reactions.reactionsBySeat}
        seats={reactions.seats}
      />
    </div>
  );
}
