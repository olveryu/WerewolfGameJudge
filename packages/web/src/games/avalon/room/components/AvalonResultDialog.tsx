/**
 * 阿瓦隆投票与任务结果面板：展示服务端倒计时，到期后自动推进。
 */
import './AvalonResultPanel.css';

import type { ReactNode } from 'react';

import { DecisionDialog } from '@/components/DecisionDialog';
import type { SubmitKey } from '@/components/keyPress';
import { StageSettleRescue } from '@/features/room/components/StageSettleRescue';
import { TESTIDS } from '@/testids';

/** 结算面板：banner 是对话框标题，outcome 决定横幅颜色；有 bannerImageSrc 时标题上方渲染全宽横幅图。 */
export function AvalonResultDialog({
  open,
  onExitComplete,
  banner,
  bannerImageSrc,
  outcome,
  kind,
  remainingSeconds,
  isOverdue,
  isHost,
  retryKey,
  children,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete: () => void;
  readonly banner: string;
  readonly bannerImageSrc?: string;
  readonly outcome: 'positive' | 'negative';
  /** Which settlement this is; keys the panel / banner / close test ids. */
  readonly kind: 'vote' | 'quest';
  readonly remainingSeconds: number | null;
  readonly isOverdue: boolean;
  readonly isHost: boolean;
  /** The host's overdue-settle retry key (a room command key). */
  readonly retryKey: SubmitKey;
  readonly children: ReactNode;
}) {
  return (
    <DecisionDialog
      logName={`AvalonResultDialog「${kind}」`}
      open={open}
      onExitComplete={onExitComplete}
      onClose={null}
      density={kind === 'vote' ? 'compact' : 'regular'}
      testId={TESTIDS.avalonResultPanel(kind)}
      titleTestId={TESTIDS.avalonResultBanner(kind)}
      beforeTitle={
        <>
          {bannerImageSrc !== undefined && (
            <img
              crossOrigin="anonymous"
              src={bannerImageSrc}
              alt=""
              decoding="async"
              className="avalon-result-banner-image"
              data-testid={TESTIDS.avalonResultBannerImage(kind)}
            />
          )}
          {kind === 'vote' && <p className="avalon-vote-result-eyebrow">圆桌投票</p>}
        </>
      }
      title={
        <span className="avalon-result-banner" data-kind={kind} data-outcome={outcome}>
          {banner}
        </span>
      }
      actions={{ kind: 'auto', reason: 'The result advances to the next stage on its countdown.' }}
    >
      {children}
      {remainingSeconds === null && <p>等待进入下一阶段…</p>}
      {remainingSeconds !== null && remainingSeconds > 0 && <p>{`${remainingSeconds} 秒后继续`}</p>}
      <StageSettleRescue
        remainingSeconds={remainingSeconds}
        isOverdue={isOverdue}
        isHost={isHost}
        retryKey={retryKey}
        waitingLabel="等待进入下一阶段…"
      />
    </DecisionDialog>
  );
}
