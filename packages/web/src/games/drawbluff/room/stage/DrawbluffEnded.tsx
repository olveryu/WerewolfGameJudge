import { HeadingsUnderTitle } from '@/components/SectionHeading';
import { DrawingReactionCountList } from '@/features/drawing/components/DrawingReactionCountList';
import type { DrawingReactionCounts } from '@/features/drawing/model/drawingReactions';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { RoomTaskHeading } from '@/features/room/components/RoomTaskHeading';
import { TESTIDS } from '@/testids';
import IconTrophyOutline from '~icons/ion/trophy-outline';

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
      <RoomTaskHeading icon={<IconTrophyOutline />} title="本局结束" />
      <HeadingsUnderTitle>
        <RoomRanking kind="final" title="最终排名" rows={ranking} />
      </HeadingsUnderTitle>
      <p className="drawbluff-ended-reactions">
        <span className="drawbluff-ended-reactions-label">画作互动</span>
        <DrawingReactionCountList counts={reactionCounts} look="labeled" />
      </p>
    </section>
  );
}
