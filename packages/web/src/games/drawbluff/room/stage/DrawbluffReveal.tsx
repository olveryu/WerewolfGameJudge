import type { ReactNode } from 'react';

import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import type { KeySpec } from '@/components/keyPress';
import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { DrawingReactionEffects } from '@/features/drawing/components/DrawingReactionEffects';
import { RoomRanking, type RoomRankingRoundRow } from '@/features/room/components/RoomRanking';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { TESTIDS } from '@/testids';
import IconSparklesOutline from '~icons/ion/sparkles-outline';

import type { DrawbluffReactionScene } from './DrawbluffArtworkCard';
import { DrawbluffPersonTag } from './DrawbluffPersonTag';
import { DrawbluffPictureFrame, type DrawbluffPictureState } from './DrawbluffPictureFrame';
import type { DrawbluffPerson, DrawbluffRevealModel } from './drawbluffRevealModel';
import { DRAWBLUFF_STAGE_MAX_WIDTH } from './drawbluffStageLayout';

/** Up to this many unpicked fakes read inline in one line; more fold behind 「没人选 · n 个」. */
const DRAWBLUFF_UNPICKED_INLINE_MAX = 3;

export interface DrawbluffRevealProps {
  readonly model: DrawbluffRevealModel;
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  /** A guesser's compact reaction chips on the truth card; null for the artist and spectators. */
  readonly reactionChips: ReactNode | null;
  readonly reactions: DrawbluffReactionScene;
  readonly roundRanking: readonly RoomRankingRoundRow[];
  /** The host's 继续; null shows everyone else the viewer notice. */
  readonly nextPress: KeySpec | null;
}

/**
 * One picture's reveal: the truth card (who drew it, who guessed it), each picked fake with who it
 * fooled, the unpicked fakes, then this picture's board. The body scrolls in one named, focusable
 * region (on a 15-seat table it is taller than the screen, and it may hold no focusable item, so
 * a keyboard could not scroll it otherwise); the host's key or the notice stays in the footer.
 */
export function DrawbluffReveal(props: DrawbluffRevealProps) {
  const { model } = props;
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={<RoomTaskHeading icon={<IconSparklesOutline />} title="答案揭晓" />}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      testId={TESTIDS.drawbluffReveal}
      footer={
        props.nextPress === null ? (
          <RoomViewerNotice testId={TESTIDS.drawbluffViewerNotice}>等待房主继续</RoomViewerNotice>
        ) : (
          <Button {...props.nextPress}>继续</Button>
        )
      }
    >
      <div
        className="drawbluff-reveal-scroll"
        // eslint-disable-next-line no-restricted-syntax -- a focusable scroll container needs a name, and region carries it
        role="region"
        aria-label="本张揭晓"
        tabIndex={0}
      >
        <div className="drawbluff-truth-card">
          <div className="drawbluff-truth-top">
            <span className="drawbluff-truth-label">真正的题目</span>
            {props.reactionChips}
          </div>
          <div className="drawbluff-truth-body">
            <div className="drawbluff-truth-thumb">
              <DrawbluffPictureFrame picture={props.picture} alt={props.alt} retrySize="sm" />
            </div>
            <div className="drawbluff-truth-facts">
              <p className="drawbluff-truth-word">{model.truth.text}</p>
              <p className="drawbluff-people-line">
                <DrawbluffPersonTag person={model.truth.artist} />
                <span>画</span>
              </p>
              {model.truth.guessers.length > 0 && (
                <p className="drawbluff-people-line">
                  <span>猜中</span>
                  <People people={model.truth.guessers} />
                </p>
              )}
            </div>
          </div>
          <DrawingReactionEffects
            key={props.reactions.pictureNumber}
            reactionsBySeat={props.reactions.reactionsBySeat}
            seats={props.reactions.seats}
          />
        </div>
        {model.picked.length > 0 && (
          <ul className="drawbluff-fake-list" aria-label="骗到人的答案">
            {model.picked.map((fake) => (
              <li key={fake.id} className="drawbluff-fake-row">
                <span className="drawbluff-fake-text">{fake.text}</span>
                <span className="drawbluff-people-line">
                  <DrawbluffPersonTag person={fake.author} />
                  <span>骗到</span>
                  <People people={fake.fooled} />
                </span>
              </li>
            ))}
          </ul>
        )}
        <Unpicked fakes={model.unpicked} />
        <HeadingsUnderTitle>
          <RoomRanking kind="round" title="本张得分" rows={props.roundRanking} />
        </HeadingsUnderTitle>
      </div>
    </RoomTaskFrame>
  );
}

function People({ people }: { readonly people: readonly DrawbluffPerson[] }) {
  return people.map((person) => <DrawbluffPersonTag key={person.seat} person={person} />);
}

/** The fakes nobody picked, as one gray line: inline while few, folded when many. */
function Unpicked({ fakes }: { readonly fakes: DrawbluffRevealModel['unpicked'] }) {
  if (fakes.length === 0) return null;
  const text = fakes.map((fake) => `${fake.text}（${fake.author.displayName}）`).join(' · ');
  if (fakes.length <= DRAWBLUFF_UNPICKED_INLINE_MAX) {
    return <p className="drawbluff-unpicked">{`没人选 ${text}`}</p>;
  }
  return (
    <div className="drawbluff-unpicked-fold">
      <Disclosure
        variant="panel"
        label={`没人选 · ${fakes.length} 个`}
        defaultOpen={false}
        tail={null}
      >
        <p className="drawbluff-unpicked">{text}</p>
      </Disclosure>
    </div>
  );
}
