import { NestedHeadings } from '@/components/SectionHeading';
import { DrawingReactionSummary } from '@/features/drawing/components/DrawingReactionCountList';
import type { DrawingReactionCounts } from '@/features/drawing/model/drawingReactions';
import { RoomWorkspaceBanner } from '@/features/room/components/RoomBanner';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { TESTIDS } from '@/testids';

import { createDrawbluffRoomSummarySettings } from '../drawbluffRoomAdapter';

/**
 * The ended game: the final ranking and the game's reaction totals. A plain section in the room's
 * workspace, which is the one scroll container (a 15-seat ranking is taller than the screen); it
 * sets no height or overflow of its own.
 */
export function DrawbluffEnded({
  config,
  ranking,
  reactionCounts,
}: {
  readonly ranking: readonly RoomRankingRow[];
  readonly config: Parameters<typeof createDrawbluffRoomSummarySettings>[0];
  readonly reactionCounts: DrawingReactionCounts;
}) {
  return (
    <section className="drawbluff-ended" data-testid={TESTIDS.drawbluffEnded}>
      <RoomWorkspaceBanner
        gameType="drawbluff"
        title="画里有话"
        playerCount={config.numberOfPlayers}
        settings={createDrawbluffRoomSummarySettings(config)}
      />
      <NestedHeadings>
        <RoomRanking kind="final" title="最终排名" rows={ranking} />
        <DrawingReactionSummary kind="pictures" counts={reactionCounts} />
      </NestedHeadings>
    </section>
  );
}
