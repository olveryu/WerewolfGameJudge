/**
 * The one place a waiting room command is shown to the user (a failed one is shown by
 * `presentRoomCommandFailure`).
 *
 * The outbox holds a command while the link is not live and sends it by itself once it is
 * (`CommandOutbox`). The key that sent it is busy meanwhile; this host says why, through the
 * toaster: the one surface no overlay covers (docs/DESIGN.md「浮层」, Errors and notices). The
 * notice leaves when nothing is held any more: the commands went out, or the outbox gave them up
 * and their own failure toast follows.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';

import { toast } from '@/components/AppToaster';
import { useServices } from '@/contexts/ServiceContext';
import type { HeldCommand } from '@/platform/realtime/heldCommands';
import { roomScreenLog } from '@/utils/logger';

/**
 * How long commands are held before the notice shows. One second is the longest wait a user sits
 * through without feedback (Nielsen's response-time limits); a foreground resync ends inside it,
 * so the common recovery shows nothing.
 */
export const HELD_COMMAND_NOTICE_DELAY_MS = 1_000;

const NOTICE_ID = 'room-command-held';

function describeHeld(held: readonly HeldCommand[]): string | null {
  const first = held[0];
  if (first === undefined) return null;
  return held.length === 1
    ? `「${first.label}」会在连上后自动提交`
    : `「${first.label}」等 ${held.length} 个操作会在连上后自动提交`;
}

export function HeldCommandNoticeHost() {
  const { heldRoomCommands } = useServices();
  const held = useSyncExternalStore(heldRoomCommands.subscribe, heldRoomCommands.getSnapshot);
  const heldCount = held.length;
  const isWaiting = heldCount > 0;
  const [isDue, setIsDue] = useState(false);
  // Nothing held any more ends the notice (adjusting state on a store change).
  if (!isWaiting && isDue) setIsDue(false);

  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(() => setIsDue(true), HELD_COMMAND_NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isWaiting]);

  // Takes the notice down when the wait ends or the host unmounts.
  useEffect(() => {
    if (!isDue) return;
    return () => toast.dismiss(NOTICE_ID);
  }, [isDue]);

  const description = isDue ? describeHeld(held) : null;
  useEffect(() => {
    if (description === null) return;
    roomScreenLog.info('held command notice shown', { notice: description, heldCount });
    toast.info('等待连接恢复', { id: NOTICE_ID, description, duration: Infinity });
  }, [description, heldCount]);

  return null;
}
