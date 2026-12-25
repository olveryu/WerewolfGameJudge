/**
 * 阿瓦隆对局记录共享件：单轮湖仙节。
 *
 * - 已完成：显示交接双方及保密提示；查验结果只进入终局复盘。
 * - 进行中：只写持有人查验进行中，不写被选目标——token 尚未移交，
 *   目标公开的时点是 acknowledge，不是 check；
 * - 终局未发生：仅终局时渲染，局中不渲染未来轮次的未发生行；原因由
 *   记录口径 formatAvalonLadySkipped 按轮次状态推导，与复盘同源。
 */
import './AvalonRecord.css';

import {
  AVALON_LADY_ROUNDS,
  type AvalonRoundRecordView,
} from '@game-judge/game-engine/games/avalon/public';

import { PlacedHeading } from '@/components/SectionHeading';
import { JournalTransfer } from '@/features/room/components/JournalRows';
import type { ReviewTransfer } from '@/features/room/review/types';

import { formatAvalonLadySkipped } from '../avalonRecordCopy';

/** 单轮湖仙节：已完成 / 进行中 / 终局未发生三态，其余情况不渲染。 */
export function AvalonRecordLakeSection({
  afterRound,
  record,
  completed,
  inProgressHolderSeat,
  ended,
  testIdPrefix,
}: {
  readonly afterRound: number;
  readonly record: AvalonRoundRecordView;
  readonly completed: ReviewTransfer | null;
  readonly inProgressHolderSeat: number | null;
  readonly ended: boolean;
  readonly testIdPrefix?: string;
}) {
  const ladyRounds: readonly number[] = AVALON_LADY_ROUNDS;
  if (!ladyRounds.includes(afterRound)) return null;
  const prefix = testIdPrefix ?? `avalon-history-lake-${afterRound}`;
  if (completed !== null) {
    return <JournalTransfer transfer={completed} testId={prefix} />;
  }
  if (inProgressHolderSeat !== null) {
    return (
      <section className="avalon-lake" data-testid={prefix}>
        <PlacedHeading className="avalon-lake-title">湖仙查验</PlacedHeading>
        <p className="avalon-lake-line">{inProgressHolderSeat + 1} 号查验进行中</p>
      </section>
    );
  }
  if (!ended) return null;
  return (
    <section className="avalon-lake" data-testid={prefix}>
      <PlacedHeading className="avalon-lake-title">湖仙查验</PlacedHeading>
      <p className="avalon-lake-line">{formatAvalonLadySkipped(record)}</p>
    </section>
  );
}
