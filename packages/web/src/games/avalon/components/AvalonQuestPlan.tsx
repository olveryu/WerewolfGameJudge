import './AvalonQuestPlan.css';

import type { AvalonPlayerCount } from '@game-judge/game-engine/games/avalon/public';

import flag from '@/assets/journal/flag.svg';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';

import { avalonQuestPlan, LADY_STEPS } from '../questPlan';

/** The same public mission card for the creation form and room board. */
export function AvalonQuestPlan({
  playerCount,
  showToken = true,
}: {
  readonly playerCount: AvalonPlayerCount;
  readonly showToken?: boolean;
}) {
  const plan = avalonQuestPlan(playerCount);
  return (
    <div className="avalon-quest-plan">
      <div className="avalon-quest-heading">
        <strong>
          <InkWash src={flag} />
          任务人数
        </strong>
        <span>
          {plan.hasExceptions ? `未标注的轮次：${plan.standard} 张失败牌就失败` : plan.threshold}
        </span>
      </div>
      <ol className="avalon-quest-rounds" aria-label="任务人数">
        {plan.rounds.map(({ round, size, fails }) => (
          <li key={round}>
            <span className="avalon-quest-round">第{round}轮</span>
            <span className="avalon-quest-size">
              {size}
              <span className="visually-hidden">人</span>
            </span>
            {fails !== plan.standard && (
              <strong className="avalon-quest-round ink-focus">需{fails}败</strong>
            )}
          </li>
        ))}
      </ol>
      {showToken && plan.hasLady && (
        <section className="avalon-lady-token">
          <strong className="ink-underline">
            <InkIcon name="drop" />
            湖中仙女
          </strong>
          <ol className="ink-steps">
            {LADY_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
