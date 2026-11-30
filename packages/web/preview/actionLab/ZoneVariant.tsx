/**
 * Variant C, the action zone: one docked area that exists only on your turn, holds every choice of
 * the step as a full-width key, and turns into the confirmation in place. Tools live in the header.
 */
import { Button } from '@/components/Button';

import { LabFrame, LabHeaderMenu, LabInlineNotice } from './LabFrame';
import { describeAction, type LabAction, type LabPickSeatAction } from './scenarios';
import {
  type LabInlineFlowControls,
  type LabSession,
  resolveAutoArmedAction,
  useInlineFlow,
} from './useLabSession';

/** The label of the key that carries out a confirmed action. */
export function describeConfirmKey(action: LabAction): string {
  if (action.kind === 'view') return '查看';
  return action.kind === 'pickSeat' ? `确认${action.label}` : '确定';
}

function ZoneChoices({
  session,
  inline,
  armed,
}: {
  readonly session: LabSession;
  readonly inline: LabInlineFlowControls;
  readonly armed: LabPickSeatAction | null;
}) {
  const keys = session.scenario.actions.flatMap((action) =>
    action.kind === 'pickSeat' ? [] : [action],
  );
  return (
    <>
      <p className="lab-kicker">轮到你</p>
      <h2 className="lab-title">{session.scenario.stepTitle}</h2>
      {armed !== null && (
        <p className="lab-hint">
          点座位{armed.label}
          {keys.length > 0 ? '，或选择下方操作' : ''}
        </p>
      )}
      {keys.length > 0 && (
        <div className="lab-stack">
          {keys.map((action) => (
            <Button
              key={action.key}
              size="lg"
              fullWidth
              variant={action.kind === 'direct' && action.quiet === true ? 'secondary' : 'primary'}
              onClick={() => inline.ask(action, null)}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
}

function ZoneContent({
  session,
  inline,
  armed,
}: {
  readonly session: LabSession;
  readonly inline: LabInlineFlowControls;
  readonly armed: LabPickSeatAction | null;
}) {
  const { outcome, scenario } = session;
  const { flow } = inline;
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
    return (
      <>
        <p className="lab-kicker">{scenario.stepTitle}</p>
        <h2 className="lab-title">{describeAction(flow.action, flow.seat)}？</h2>
        <div className="lab-confirm-row">
          <Button variant="secondary" size="lg" onClick={inline.reset}>
            取消
          </Button>
          <Button size="lg" onClick={inline.confirm}>
            {describeConfirmKey(flow.action)}
          </Button>
        </div>
      </>
    );
  }
  return <ZoneChoices session={session} inline={inline} armed={armed} />;
}

export function ZoneVariant({ session }: { readonly session: LabSession }) {
  const inline = useInlineFlow(session);
  const { scenario, outcome } = session;
  const armed = resolveAutoArmedAction(session);
  const { flow } = inline;
  const canPickSeat = flow.kind === 'idle' || (flow.kind === 'confirm' && flow.seat !== null);
  const hasZone =
    outcome.kind === 'result' || (outcome.kind === 'acting' && scenario.actions.length > 0);
  return (
    <LabFrame
      session={session}
      headerActions={<LabHeaderMenu scenario={scenario} />}
      seats={{
        eligible: armed !== null && canPickSeat ? armed.eligible : null,
        selected: session.selectedSeat,
        onSeatTap: (seat) => {
          if (armed !== null) inline.ask(armed, seat);
        },
      }}
    >
      {hasZone && (
        <section className="lab-zone" aria-live="polite" aria-label="你的行动">
          <ZoneContent session={session} inline={inline} armed={armed} />
        </section>
      )}
    </LabFrame>
  );
}
