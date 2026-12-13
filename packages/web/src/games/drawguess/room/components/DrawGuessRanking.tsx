import { InfoSheet } from '@/components/InfoSheet';
import { RoomRanking, type RoomRankingRow } from '@/features/room/components/RoomRanking';

/**
 * The live cumulative ranking, opened from the room information bar without pausing the round.
 * The bar draws the entry; this sheet is only what it opens.
 */
export function DrawGuessRankingSheet({
  open,
  rows,
  onClose,
}: {
  readonly open: boolean;
  readonly rows: readonly RoomRankingRow[];
  readonly onClose: () => void;
}) {
  return (
    <InfoSheet
      open={open}
      title="本局总排名"
      onClose={onClose}
      header={{ description: '累计总分排名 · 同分并列', closeLabel: '关闭总排名' }}
    >
      <RoomRanking kind="standings" title="玩家积分" rows={rows} />
    </InfoSheet>
  );
}
