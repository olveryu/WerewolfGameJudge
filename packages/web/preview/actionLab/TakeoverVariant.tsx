/**
 * Variant D, the takeover: on your turn the phone becomes a controller that shows one decision per
 * screen (choose, target, confirm), and gives the room back once the step is submitted.
 */
import { Button } from '@/components/Button';

import { LabFrame, LabHeaderMenu, LabInlineNotice } from './LabFrame';
import {
  describeAction,
  LAB_SEAT_COUNT,
  type LabPickSeatAction,
  type LabScenario,
} from './scenarios';
import { type LabInlineFlowControls, type LabSession, useInlineFlow } from './useLabSession';
import { describeConfirmKey } from './ZoneVariant';

const SEATS = Array.from({ length: LAB_SEAT_COUNT }, (_, index) => index + 1);

/** A step whose only action picks a seat opens straight on the target screen. */
function findSoleTargetAction(scenario: LabScenario): LabPickSeatAction | null {
  const [only, ...rest] = scenario.actions;
  return rest.length === 0 && only?.kind === 'pickSeat' ? only : null;
}

function TargetScreen({
  action,
  inline,
  canGoBack,
}: {
  readonly action: LabPickSeatAction;
  readonly inline: LabInlineFlowControls;
  readonly canGoBack: boolean;
}) {
  return (
    <>
      <p className="lab-kicker">轮到你了</p>
      <h2 className="lab-title">{action.label}谁？</h2>
      <div className="lab-target-grid">
        {SEATS.map((seat) => (
          <Button
            key={seat}
            variant="secondary"
            size="lg"
            disabled={!action.eligible.includes(seat)}
            onClick={() => inline.ask(action, seat)}
          >
            {seat}号
          </Button>
        ))}
      </div>
      {canGoBack && (
        <Button variant="ghost" fullWidth onClick={inline.reset}>
          返回
        </Button>
      )}
    </>
  );
}

function ChooseScreen({
  scenario,
  inline,
}: {
  readonly scenario: LabScenario;
  readonly inline: LabInlineFlowControls;
}) {
  return (
    <>
      <p className="lab-kicker">轮到你了</p>
      <h2 className="lab-title">{scenario.stepTitle}</h2>
      <p className="lab-hint">{scenario.instruction}</p>
      <div className="lab-stack">
        {scenario.actions.map((action) => (
          <Button
            key={action.key}
            size="lg"
            fullWidth
            variant={action.kind === 'direct' && action.quiet === true ? 'secondary' : 'primary'}
            onClick={() =>
              action.kind === 'pickSeat' ? inline.pickTarget(action) : inline.ask(action, null)
            }
          >
            {action.label}
          </Button>
        ))}
      </div>
    </>
  );
}

function TakeoverScreen({
  session,
  inline,
}: {
  readonly session: LabSession;
  readonly inline: LabInlineFlowControls;
}) {
  const { scenario, outcome } = session;
  const { flow } = inline;
  const soleTarget = findSoleTargetAction(scenario);
  if (outcome.kind === 'result') {
    return (
      <LabInlineNotice
        kicker={outcome.notice.title}
        text={outcome.notice.text}
        onAcknowledge={session.acknowledge}
      />
    );
  }
  if (flow.kind === 'viewing') {
    return (
      <LabInlineNotice
        kicker={flow.action.content.title}
        text={flow.action.content.text}
        onAcknowledge={inline.finishViewing}
      />
    );
  }
  if (flow.kind === 'confirm') {
    const { action } = flow;
    return (
      <>
        <p className="lab-kicker">{scenario.stepTitle}</p>
        <h2 className="lab-title">{describeAction(action, flow.seat)}？</h2>
        <div className="lab-stack">
          <Button size="lg" fullWidth onClick={inline.confirm}>
            {describeConfirmKey(action)}
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() =>
              action.kind === 'pickSeat' && soleTarget === null
                ? inline.pickTarget(action)
                : inline.reset()
            }
          >
            返回
          </Button>
        </div>
      </>
    );
  }
  if (flow.kind === 'target') {
    return <TargetScreen action={flow.action} inline={inline} canGoBack />;
  }
  return soleTarget === null ? (
    <ChooseScreen scenario={scenario} inline={inline} />
  ) : (
    <TargetScreen action={soleTarget} inline={inline} canGoBack={false} />
  );
}

export function TakeoverVariant({ session }: { readonly session: LabSession }) {
  const inline = useInlineFlow(session);
  const { scenario, outcome } = session;
  const isTakingOver =
    outcome.kind === 'result' || (outcome.kind === 'acting' && scenario.actions.length > 0);
  return (
    <LabFrame
      session={session}
      headerActions={<LabHeaderMenu scenario={scenario} />}
      seats={{ eligible: null, selected: null, onSeatTap: () => {} }}
      cover={
        isTakingOver && (
          <section className="lab-takeover" aria-live="polite" aria-label="你的行动">
            <TakeoverScreen session={session} inline={inline} />
          </section>
        )
      }
    >
      {null}
    </LabFrame>
  );
}
