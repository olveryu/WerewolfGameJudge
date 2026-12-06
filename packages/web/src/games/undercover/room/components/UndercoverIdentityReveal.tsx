/**
 * The undercover word-card reveal: the effective seat's own card (a takeover shows the bot's).
 * Visibility comes from the server-trimmed word card; a civilian and the undercover see the same
 * card but for the word, the blank knows it is blank. Until the view is on record the card stays
 * and its key shows it is busy.
 */
import { useOverlayContent } from '@/components/useOverlayContent';
import { IdentityRevealDialog } from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { TESTIDS } from '@/testids';

import type { UndercoverRoundControls } from '../hooks/useUndercoverRoundControls';
import { toUndercoverIdentityReveal } from './UndercoverRoleCardAdapter';

const REVEAL_TEST_IDS = {
  dialog: TESTIDS.undercoverWordModal,
  name: TESTIDS.undercoverWord,
} as const;

export function UndercoverIdentityReveal({
  controls,
  isControlled,
}: {
  readonly controls: UndercoverRoundControls;
  /** The viewer drives a bot's seat: the card shows the takeover row. */
  readonly isControlled: boolean;
}) {
  // The open card keeps its identity while open, so the exit leaves showing it.
  const held = useOverlayContent(controls.card);
  if (held.content === null) return null;
  const reveal = toUndercoverIdentityReveal(held.content, isControlled);
  return (
    <IdentityRevealDialog
      open={held.open}
      entry={{
        kind: controls.entrance,
        art: reveal.art,
        seat: held.content.seat,
        acknowledgeBlocked: controls.commands.flight.inFlight,
        onAcknowledge: controls.shouldConfirm ? controls.confirmCard : controls.closeCard,
      }}
      role={reveal.role}
      face={reveal.face}
      gameType="undercover"
      onExitComplete={held.onExitComplete}
      testIds={REVEAL_TEST_IDS}
    />
  );
}
