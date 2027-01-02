import type { ReactNode } from 'react';

import { Button } from '@/components/Button';
import type { KeySpec } from '@/components/keyPress';
import { DrawingAnswerBanner } from '@/features/drawing/components/DrawingAnswerBanner';
import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import { countDrawingReactions } from '@/features/drawing/model/drawingReactions';
import type { DrawingResult } from '@/features/drawing/model/drawingResult';
import type { RoomRankingRoundRow } from '@/features/room/components/RoomRanking';
import { RoomTaskFrame } from '@/features/room/components/RoomTaskFrame';
import { RoomViewerNotice } from '@/features/room/components/RoomViewerNotice';
import { TESTIDS } from '@/testids';

import type { DrawbluffReactionScene } from './DrawbluffArtworkCard';
import { DrawbluffPictureFrame, type DrawbluffPictureState } from './DrawbluffPictureFrame';

export interface DrawbluffRevealProps {
  readonly result: DrawingResult;
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  readonly reactionChips: ReactNode | null;
  readonly reactions: DrawbluffReactionScene;
  readonly roundRanking: readonly RoomRankingRoundRow[];
  readonly nextPress: KeySpec | null;
}

export function DrawbluffReveal(props: DrawbluffRevealProps) {
  return (
    <RoomTaskFrame
      gameType="drawbluff"
      header={null}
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
        {props.result.kind === 'ballot' &&
          props.result.correct.length === 0 &&
          props.result.picked.length === 0 &&
          props.result.unpicked.length === 0 && <p>无人提交假答案，跳过投票，本幅不计分。</p>}
        <DrawingAnswerBanner
          result={props.result}
          picture={<DrawbluffPictureFrame picture={props.picture} alt={props.alt} size="md" />}
          fullscreen={
            props.picture.kind === 'loaded' ? { src: props.picture.uri, alt: props.alt } : null
          }
          reactions={{
            sceneKey: props.reactions.pictureNumber,
            reactionsBySeat: props.reactions.reactionsBySeat,
            seats: props.reactions.seats,
          }}
          gifts={
            props.reactionChips ?? (
              <DrawingReactionCountList
                look="labeled"
                counts={countDrawingReactions(Object.values(props.reactions.reactionsBySeat))}
              />
            )
          }
          ranking={props.roundRanking}
        />
      </div>
    </RoomTaskFrame>
  );
}
