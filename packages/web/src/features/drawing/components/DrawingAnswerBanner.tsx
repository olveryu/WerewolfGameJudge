import './DrawingAnswerBanner.css';

import type { ReactNode } from 'react';

import { Disclosure } from '@/components/Disclosure';
import { ExpandableImage } from '@/components/ExpandableImage';
import { RoomRanking, type RoomRankingRoundRow } from '@/features/room/components/RoomRanking';
import { TESTIDS } from '@/testids';

import type { DrawingReaction } from '../model/drawingReactions';
import type { DrawingResult as Result } from '../model/drawingResult';
import { DrawingReactionEffects } from './DrawingReactionEffects';
import { DrawingResult } from './DrawingResult';

export function DrawingAnswerBanner({
  result,
  picture,
  fullscreen,
  reactions,
  gifts,
  ranking,
}: {
  readonly result: Result;
  readonly picture: ReactNode;
  readonly fullscreen: { readonly src: string; readonly alt: string } | null;
  readonly reactions: {
    readonly sceneKey: number;
    readonly reactionsBySeat: Readonly<Record<number, DrawingReaction>>;
    readonly seats: readonly { readonly seat: number; readonly displayName: string }[];
  };
  readonly gifts: ReactNode;
  readonly ranking: readonly RoomRankingRoundRow[];
}) {
  const unit = result.kind === 'order' ? '本轮' : '本张';
  const label = result.kind === 'order' ? '本轮答案' : '真正的题目';
  return (
    <div
      className="drawing-answer-banner"
      role="group"
      aria-label={`${label}：${result.word}`}
      data-testid={TESTIDS.drawingAnswerBanner}
    >
      <div className="drawing-answer-picture">
        {fullscreen === null ? (
          picture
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
            {picture}
          </ExpandableImage>
        )}
        <DrawingReactionEffects
          key={reactions.sceneKey}
          reactionsBySeat={reactions.reactionsBySeat}
          seats={reactions.seats}
        />
      </div>
      {gifts}
      <span className="visually-hidden">{label}</span>
      <DrawingResult result={result} live />
      <Disclosure variant="panel" label="全员得分与总排名" tail={null} defaultOpen={false}>
        <RoomRanking kind="round" title={`${unit}得分`} columns={[unit, '总分']} rows={ranking} />
      </Disclosure>
    </div>
  );
}
