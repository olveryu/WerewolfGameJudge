/**
 * Variant B, the October client: on your turn the seats take the tap directly and the bottom panel
 * holds at most a few full-width keys, with every confirmation in a dialog.
 */
import { Button } from '@/components/Button';

import { LabFrame, openLabEntry } from './LabFrame';
import { LAB_HOST_TOOL_LABELS, listUtilityLabels } from './scenarios';
import {
  confirmSeatInDialog,
  type LabSession,
  pressActionInDialog,
  resolveAutoArmedAction,
  useResultDialog,
} from './useLabSession';

export function OctoberVariant({ session }: { readonly session: LabSession }) {
  useResultDialog(session);
  const { scenario, outcome } = session;
  const armed = resolveAutoArmedAction(session);
  const keys =
    outcome.kind === 'acting'
      ? scenario.actions.flatMap((action) => (action.kind === 'pickSeat' ? [] : [action]))
      : [];
  const tools = [...listUtilityLabels(scenario), ...(scenario.isHost ? LAB_HOST_TOOL_LABELS : [])];
  return (
    <LabFrame
      session={session}
      seats={{
        eligible: armed?.eligible ?? null,
        selected: session.selectedSeat,
        onSeatTap: (seat) => {
          if (armed !== null) confirmSeatInDialog(session, armed, seat);
        },
      }}
    >
      <div className="lab-panel">
        {keys.length > 0 && (
          <div className="lab-stack">
            {keys.map((action) => (
              <Button
                key={action.key}
                size="lg"
                fullWidth
                variant={
                  action.kind === 'direct' && action.quiet === true ? 'secondary' : 'primary'
                }
                onClick={() => pressActionInDialog(session, action)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        )}
        <div className="lab-tools">
          {tools.map((label) => (
            <Button key={label} variant="ghost" size="sm" onClick={() => openLabEntry(label)}>
              {label}
            </Button>
          ))}
        </div>
      </div>
    </LabFrame>
  );
}
