import { DRAWBLUFF_POINTS } from '@game-judge/game-engine/games/drawbluff/public';
import type { ReactNode } from 'react';

import { ActionArt } from '@/components/ActionArt';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import type { KeySpec } from '@/components/keyPress';
import { NestedHeadings } from '@/components/SectionHeading';
import { DrawingAnswerBanner } from '@/features/drawing/components/DrawingAnswerBanner';
import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import { countDrawingReactions } from '@/features/drawing/model/drawingReactions';
import { RoomRanking, type RoomRankingRoundRow } from '@/features/room/components/RoomRanking';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { TESTIDS } from '@/testids';

import type { DrawbluffReactionScene } from './DrawbluffArtworkCard';
import { DrawbluffPersonTag } from './DrawbluffPersonTag';
import { DrawbluffPictureFrame, type DrawbluffPictureState } from './DrawbluffPictureFrame';
import type { DrawbluffPerson, DrawbluffRevealModel } from './drawbluffRevealModel';

/** Up to this many unpicked fakes show one per line; more fold behind 「没人选 · n 个」. */
const DRAWBLUFF_UNPICKED_INLINE_MAX = 3;

export interface DrawbluffRevealProps {
  readonly model: DrawbluffRevealModel;
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  /** A guesser's reaction chips under the answer banner; null for the artist and spectators. */
  readonly reactionChips: ReactNode | null;
  readonly reactions: DrawbluffReactionScene;
  readonly roundRanking: readonly RoomRankingRoundRow[];
  /** The host's 继续; null shows everyone else the viewer notice. */
  readonly nextPress: KeySpec | null;
}

/**
 * One picture's reveal: the shared answer banner as a stamped card (who drew it, who guessed it),
 * a guesser's reaction keys, the fakes as paper slips (whom each picked fake fooled, then the
 * unpicked ones), then this picture's board. The body scrolls in one named, focusable region (on a 15-seat table it is
 * taller than the screen, and it may hold no focusable item, so a keyboard could not scroll it
 * otherwise); the host's key or the notice stays in the footer.
 */
export function DrawbluffReveal(props: DrawbluffRevealProps) {
  const { model } = props;
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={<RoomTaskHeading icon={<ActionArt name="eye" />} title="答案揭晓" />}
      inset="wide"
      testId={TESTIDS.drawbluffReveal}
      footer={
        props.nextPress === null ? (
          <RoomViewerNotice testId={TESTIDS.drawbluffViewerNotice}>等待房主继续</RoomViewerNotice>
        ) : (
          <Button data-testid={TESTIDS.drawbluffNext} {...props.nextPress}>
            继续
          </Button>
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
        <DrawingAnswerBanner
          label="真正的题目"
          answer={model.truth.text}
          artist={model.truth.artist}
          guessed={{ kind: 'named', people: model.truth.guessers }}
          layout="stamp"
          thumbnail={<DrawbluffPictureFrame picture={props.picture} alt={props.alt} size="sm" />}
          fullscreen={
            props.picture.kind === 'loaded' ? { src: props.picture.uri, alt: props.alt } : null
          }
          reactions={{
            sceneKey: props.reactions.pictureNumber,
            reactionsBySeat: props.reactions.reactionsBySeat,
            seats: props.reactions.seats,
          }}
        />
        {props.reactionChips ?? (
          <DrawingReactionCountList
            look="labeled"
            counts={countDrawingReactions(Object.values(props.reactions.reactionsBySeat))}
          />
        )}
        <FakeAnswers picked={model.picked} unpicked={model.unpicked} />
        <NestedHeadings>
          <RoomRanking
            kind="round"
            title="本张得分"
            columns={['本张', '总分']}
            rows={props.roundRanking}
          />
        </NestedHeadings>
      </div>
    </RoomTaskFrame>
  );
}

function People({ people }: { readonly people: readonly DrawbluffPerson[] }) {
  return people.map((person) => <DrawbluffPersonTag key={person.seat} person={person} />);
}

/**
 * The fakes: each picked fake a paper slip with the answer, author and points earned,
 * then 骗到 and whom it fooled as name tags (wrapping in their own column); then the unpicked ones
 * in one dashed box, one per line with the author, folded when many.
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
    <ul className="drawbluff-fake-list" role="list" aria-label="假答案">
      {picked.map((fake) => (
        <li key={fake.id} className="drawbluff-fake-row">
          <span className="drawbluff-fake-text">
            <span className="drawbluff-verb">假答案</span>
            <span>{fake.text}</span>
          </span>
          <span className="drawbluff-fake-people">
            <span className="drawbluff-verb">作者</span>
            <DrawbluffPersonTag person={fake.author} />
            <strong>每票 +{DRAWBLUFF_POINTS.bluff}</strong>
          </span>
          <span className="drawbluff-fake-people">
            <span className="drawbluff-verb">骗到</span>
            <span className="drawbluff-fooled">
              <People people={fake.fooled} />
            </span>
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
  const list = (
    <ul className="drawbluff-unpicked-list" role="list">
      {fakes.map((fake) => (
        <li key={fake.id}>
          <span className="drawbluff-unpicked-text">{fake.text}</span>
          <DrawbluffPersonTag person={fake.author} />
        </li>
      ))}
    </ul>
  );
  if (fakes.length <= DRAWBLUFF_UNPICKED_INLINE_MAX) {
    return (
      <>
        <span className="drawbluff-unpicked-label">没人选</span>
        {list}
      </>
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
        {list}
      </Disclosure>
    </div>
  );
}
