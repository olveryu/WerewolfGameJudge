/**
 * 阿瓦隆任务结算面板：任务揭晓时刻的全员展示（与投票结算面板同范式）。
 *
 * 横幅（任务成功 / 任务失败）+ 公开汇总（成功牌/失败牌数量；个人出牌永不公开）。
 * 等待所有座位确认后推进。
 */
import {
  type AvalonPlayerCount,
  type AvalonQuestHistoryView,
  getAvalonFailsNeeded,
} from '@game-judge/game-engine/games/avalon/public';

import type { SubmitKey } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import { TESTIDS } from '@/testids';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import { questFailureText } from '../../questPlan';
import { formatAvalonRoundLabel } from '../policy/avalonInteractionPolicy';
import { AvalonResultDialog } from './AvalonResultDialog';

/** 任务结算面板：显示结果与确认进度。 */
export function AvalonQuestResultPanel({
  entry,
  playerCount,
  remainingSeconds,
  isOverdue,
  isHost,
  retryKey,
}: {
  /** The settled quest; null closes the panel (the last one stays while it exits). */
  readonly entry: AvalonQuestHistoryView | null;
  readonly playerCount: AvalonPlayerCount;
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
  readonly isHost: boolean;
  /** The host's overdue-settle retry key (a room command key). */
  readonly retryKey: SubmitKey;
}) {
  const shown = useOverlayContent(entry);
  if (shown.content === null) return null;
  const settled = shown.content;
  const succeeded = settled.result === 'success';
  return (
    <AvalonResultDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      banner={`${formatAvalonRoundLabel(settled.round)} · ${succeeded ? '任务成功' : '任务失败'}`}
      bannerImageSrc={succeeded ? avalonVoteSuccessImage : avalonVoteFailImage}
      outcome={succeeded ? 'positive' : 'negative'}
      kind="quest"
      remainingSeconds={remainingSeconds}
      isOverdue={isOverdue}
      isHost={isHost}
      retryKey={retryKey}
    >
      <p className="avalon-result-counts" data-testid={TESTIDS.avalonQuestResultCounts}>
        成功牌 <span className="ink-number">{settled.successCount}</span> · 失败牌{' '}
        <span className="ink-number">{settled.failCount}</span>
      </p>
      <p className="ink-aside">
        {questFailureText(getAvalonFailsNeeded(playerCount, settled.round))}
      </p>
    </AvalonResultDialog>
  );
}
