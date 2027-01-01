import { PlacedHeading } from '@/components/SectionHeading';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';
import { formatRankingScore } from '@/features/room/model/rankByScore';

import type { DrawingReactionCounts } from '../model/drawingReactions';
import type { DrawingStanding } from '../model/drawingResult';
import { DrawingReactionCountList, DrawingReactionSummary } from './DrawingReactionCountList';

export function drawingRow(
  { total, received, ...person }: DrawingStanding,
  isSelf: boolean,
): RoomRankingRow {
  return {
    ...person,
    isSelf,
    points: total,
    value: formatRankingScore(total),
    showDetailOnTie: true,
    detail: <DrawingReactionCountList counts={received} look="icon" />,
  };
}

export function DrawingStandings({
  rows,
  counts,
}: {
  readonly rows: readonly RoomRankingRow[];
  readonly counts: DrawingReactionCounts;
}) {
  return (
    <>
      <RoomRanking kind="final" title="最终排名" rows={rows} />
      <DrawingReactionSummary counts={counts} />
    </>
  );
}

export function DrawingWinners({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly RoomRankingRow[];
}) {
  const leaders = rows.filter((row) => row.rank === 1);
  const first = leaders[0];
  if (!first) throw new Error('[FAIL-FAST] Missing drawing winner');
  return (
    <div className="room-banner-copy">
      <span>{title} · 本局结束</span>
      <PlacedHeading>
        {leaders.length === 1 ? `${first.displayName}夺冠` : `${leaders.length} 人并列第一`}
      </PlacedHeading>
    </div>
  );
}
