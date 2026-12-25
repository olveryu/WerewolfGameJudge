import { ActionArt } from '@/components/ActionArt';
import { InkWash } from '@/components/InkWash';
import { NestedHeadings } from '@/components/SectionHeading';
import { DrawingReactionSummary } from '@/features/drawing/components/DrawingReactionCountList';
import type { DrawingReactionCounts } from '@/features/drawing/model/drawingReactions';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';

/**
 * The ended game: the final ranking and the game's reaction totals. A plain section in the room's
 * workspace, which is the one scroll container (a 15-seat ranking is taller than the screen); it
 * sets no height or overflow of its own.
 */
export function DrawbluffEnded({
  ranking,
  reactionCounts,
}: {
  readonly ranking: readonly RoomRankingRow[];
  readonly reactionCounts: DrawingReactionCounts;
}) {
  return (
    <section className="drawbluff-ended" data-testid={TESTIDS.drawbluffEnded}>
      <div className="drawbluff-cover">
        <InkWash src={gameGuideCover('drawbluff')} className="drawbluff-landscape" />
        <RoomTaskHeading icon={<ActionArt name="seal" />} title="本局结束" />
      </div>
      <NestedHeadings>
        <RoomRanking kind="final" title="最终排名" rows={ranking} />
        <DrawingReactionSummary kind="pictures" counts={reactionCounts} />
      </NestedHeadings>
    </section>
  );
}
