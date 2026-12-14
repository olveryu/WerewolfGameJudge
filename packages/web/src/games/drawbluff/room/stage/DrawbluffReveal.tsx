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
 * One picture's reveal: the truth card (who drew it, who guessed it), the fakes card (whom each
 * picked fake fooled, then the unpicked ones), then this picture's board. The body scrolls in one
 * named, focusable region (on a 15-seat table it is taller than the screen, and it may hold no
 * focusable item, so a keyboard could not scroll it otherwise); the host's key or the notice
 * stays in the footer.
 */
export function DrawbluffReveal(props: DrawbluffRevealProps) {
  const { model } = props;
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={<RoomTaskHeading icon={<IconSparklesOutline />} title="答案揭晓" />}
      maxWidth={DRAWBLUFF_STAGE_MAX_WIDTH}
      inset="wide"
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
              <DrawbluffPictureFrame picture={props.picture} alt={props.alt} size="sm" />
            </div>
            <div className="drawbluff-truth-facts">
              <p className="drawbluff-truth-word">{model.truth.text}</p>
              <p className="drawbluff-people-line">
                <DrawbluffPersonTag person={model.truth.artist} />
                <span className="drawbluff-verb">画</span>
              </p>
              {model.truth.guessers.length > 0 && (
                <p className="drawbluff-people-line" data-look="labelled-list">
                  <span className="drawbluff-verb">猜中</span>
                  <span className="drawbluff-people-list">
                    <People people={model.truth.guessers} />
                  </span>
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
        <FakeAnswers picked={model.picked} unpicked={model.unpicked} />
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

/**
 * The fakes in one card: each picked fake on its own row (the answer, then who wrote it and whom
 * it fooled), then the unpicked ones as one gray row, inline while few and folded when many.
 */
function FakeAnswers({
  picked,
  unpicked,
}: {
  readonly picked: DrawbluffRevealModel['picked'];
  readonly unpicked: DrawbluffRevealModel['unpicked'];
}) {
  if (picked.length === 0 && unpicked.length === 0) return null;
  return (
    <ul className="drawbluff-fake-list" aria-label="假答案">
      {picked.map((fake) => (
        <li key={fake.id} className="drawbluff-fake-row">
          <span className="drawbluff-fake-text">{fake.text}</span>
          <span className="drawbluff-fake-people">
            <DrawbluffPersonTag person={fake.author} />
            <span className="drawbluff-verb">骗到</span>
            <People people={fake.fooled} />
          </span>
        </li>
      ))}
      {unpicked.length > 0 && (
        <li className="drawbluff-fake-row" data-unpicked>
          <Unpicked fakes={unpicked} />
        </li>
      )}
    </ul>
  );
}

function Unpicked({ fakes }: { readonly fakes: DrawbluffRevealModel['unpicked'] }) {
  const text = fakes.map((fake) => `${fake.text}（${fake.author.displayName}）`).join(' · ');
  if (fakes.length <= DRAWBLUFF_UNPICKED_INLINE_MAX) {
    return (
      <p className="drawbluff-unpicked">
        <span className="drawbluff-unpicked-label">没人选</span> {text}
      </p>
    );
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
