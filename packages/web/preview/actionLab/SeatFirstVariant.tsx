/**
 * Variant E, target first: tap a seat and the action for that player appears on the seat itself;
 * actions without a target sit in one compact bar and confirm on a second press of the same key.
 */
import { useState } from 'react';

import { Button } from '@/components/Button';

import { LabFrame, LabHeaderMenu, LabInlineNotice } from './LabFrame';
import type { LabViewAction } from './scenarios';
import { type LabSession, resolveAutoArmedAction } from './useLabSession';

export function SeatFirstVariant({ session }: { readonly session: LabSession }) {
  const [primedKey, setPrimedKey] = useState<string | null>(null);
  const [viewing, setViewing] = useState<LabViewAction | null>(null);
  const { scenario, outcome, selectedSeat } = session;
  const armed = viewing === null ? resolveAutoArmedAction(session) : null;
  const keys =
    outcome.kind === 'acting' && viewing === null
      ? scenario.actions.flatMap((action) => (action.kind === 'pickSeat' ? [] : [action]))
      : [];
  const notice =
    outcome.kind === 'result'
      ? { ...outcome.notice, onAcknowledge: session.acknowledge }
      : viewing === null
        ? null
        : {
            ...viewing.content,
            onAcknowledge: () => {
              session.submit(viewing, null);
              setViewing(null);
            },
          };
  return (
    <LabFrame
      session={session}
      headerActions={<LabHeaderMenu scenario={scenario} />}
      seats={{
        eligible: armed?.eligible ?? null,
        selected: selectedSeat,
        onSeatTap: (seat) => {
          setPrimedKey(null);
          session.selectSeat(selectedSeat === seat ? null : seat);
        },
        renderSeatPopover: (seat) =>
          armed !== null &&
          seat === selectedSeat && (
            <div className="lab-bubble">
              <Button size="sm" onClick={() => session.submit(armed, seat)}>
                {armed.label} {seat}号
              </Button>
            </div>
          ),
      }}
    >
      {notice !== null && (
        <section className="lab-zone" aria-live="polite" aria-label="私密信息">
          <LabInlineNotice
            kicker={notice.title}
            text={notice.text}
            onAcknowledge={notice.onAcknowledge}
          />
        </section>
      )}
      {keys.length > 0 && (
        <div className="lab-pill-bar">
          {keys.map((action) => {
            const isPrimed = primedKey === action.key;
            return (
              <Button
                key={action.key}
                variant={isPrimed ? 'primary' : 'secondary'}
                onClick={() => {
                  if (!isPrimed) {
                    session.selectSeat(null);
                    setPrimedKey(action.key);
                    return;
                  }
                  setPrimedKey(null);
                  if (action.kind === 'view') setViewing(action);
                  else session.submit(action, null);
                }}
              >
                {isPrimed ? `再点一次确认：${action.label}` : action.label}
              </Button>
            );
          })}
        </div>
      )}
    </LabFrame>
  );
}
