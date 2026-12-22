import './StageSettleCountdown.css';

import { useStageDeadline } from '../hooks/useStageDeadline';

interface StageSettleCountdownProps {
  readonly deadlineAt: number | null;
  readonly verb?: string;
}

export function StageSettleCountdown({ deadlineAt, verb = '结算' }: StageSettleCountdownProps) {
  const { remainingSeconds } = useStageDeadline({ deadlineAt, refreshIntervalMs: 100 });
  return remainingSeconds === null ? null : (
    <SettlementTime seconds={remainingSeconds} verb={verb} />
  );
}

export function SettlementTime({
  seconds,
  verb = '结算',
}: {
  readonly seconds: number;
  readonly verb?: string;
}) {
  return (
    <span className="stage-settle-countdown" role="timer">
      {seconds === 0 ? `${verb}中…` : `${seconds} 秒后${verb}`}
    </span>
  );
}
