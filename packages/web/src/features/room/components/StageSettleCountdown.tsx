import './StageSettleCountdown.css';

import type { ReactNode } from 'react';

import { useStageDeadline } from '../hooks/useStageDeadline';

interface StageSettleCountdownProps {
  readonly deadlineAt: number | null;
  readonly verb?: string;
  readonly editing?: boolean;
  readonly children?: (expired: boolean) => ReactNode;
}

export function StageSettleCountdown({
  deadlineAt,
  verb = '结算',
  editing = false,
  children,
}: StageSettleCountdownProps) {
  const { remainingSeconds } = useStageDeadline({ deadlineAt, refreshIntervalMs: 100 });
  const expired = remainingSeconds === 0;
  return (
    <>
      {remainingSeconds !== null && (
        <div className="stage-settle-countdown" role="timer">
          {expired ? `等待${verb}` : `${remainingSeconds} 秒后${verb}`}
          {editing && !expired && '，未提交的修改不会生效'}
        </div>
      )}
      {children?.(expired)}
    </>
  );
}
