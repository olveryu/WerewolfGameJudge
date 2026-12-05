/**
 * The round's record panel (警长详情, 对局记录, 昨夜信息 aside): open while the viewer wants it
 * and the round has a settled record to show (docs/room-action-zone-design.md §4.3). Every game
 * with a record declares `hasSettledRecord` from its own state; this hook is the one place that
 * keeps the panel shut once the record is gone (a restart), and the record key
 * (`buildRoundRecordAction`) shows only while it exists.
 */
import { useState } from 'react';

import { InvariantError } from '@/utils/invariantError';
import { log } from '@/utils/logger';

const recordLog = log.extend('RoundRecord');

export interface RoundRecordPanel {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

export function useRoundRecordPanel(input: {
  readonly roomCode: string;
  /** The panel's name in the log, e.g. 「对局记录」. */
  readonly label: string;
  readonly hasSettledRecord: boolean;
}): RoundRecordPanel {
  const [wantsOpen, setWantsOpen] = useState(false);
  if (wantsOpen && !input.hasSettledRecord) {
    // The record left with the round (a restart): the open panel closes with it.
    recordLog.info('round record panel closed: the round has no settled record', {
      roomCode: input.roomCode,
      label: input.label,
    });
    setWantsOpen(false);
  }
  return {
    isOpen: wantsOpen && input.hasSettledRecord,
    open: () => {
      // The record key exists only while the record does: a press without one is a projection bug.
      if (!input.hasSettledRecord) {
        throw new InvariantError('Round record opened before it settled', {
          roomCode: input.roomCode,
          label: input.label,
        });
      }
      setWantsOpen(true);
    },
    close: () => setWantsOpen(false),
  };
}
