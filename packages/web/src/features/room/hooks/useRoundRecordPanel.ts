/**
 * The round's record panel (警长详情, 对局记录, 昨夜信息 aside): open while the viewer wants it
 * and the round has a settled record to show (docs/room-action-zone-design.md §4.3). Every game
 * with a record declares `hasSettledRecord` from its own state; this hook is the one place that
 * keeps the panel shut once the record is gone (a restart), and the record key
 * (`buildRoundRecordAction`) shows only while it exists, so a press without one fails fast in
 * `useGatedPanel`.
 */
import { log } from '@/utils/logger';

import type { RoomInvariantScope } from '../model/roomInvariant';
import { type GatedPanel, useGatedPanel } from './useGatedPanel';

const recordLog = log.extend('RoundRecord');

export function useRoundRecordPanel(input: {
  readonly roomCode: string;
  readonly scope: Pick<RoomInvariantScope, 'gameType' | 'phase'>;
  /** The record key's action key (`buildRoundRecordAction` `key`). */
  readonly actionKey: string;
  /** The panel's name in the log, e.g. 「对局记录」. */
  readonly label: string;
  readonly hasSettledRecord: boolean;
}): GatedPanel {
  // The record leaves with the round (a restart): the open panel closes with it.
  return useGatedPanel({
    isGateOpen: input.hasSettledRecord,
    scope: input.scope,
    actionKey: input.actionKey,
    onClosedByGate: () =>
      recordLog.info('round record panel closed: the round has no settled record', {
        roomCode: input.roomCode,
        label: input.label,
      }),
  });
}
