/**
 * The round's record as a room action: 警长详情, 对局记录, and the host's 昨夜信息 once read — what
 * the table looks back at during and after the round. Every game renders it through these builders:
 * a key of the action zone's lookup bar, record cell (docs/room-action-zone-design.md §4.3), shown
 * only while the round has a publicly settled record (`hasSettledRecord`, declared by the game).
 * The manual (玩法, 攻略, 笔记) stays in the menu (用户 2026-12-05).
 */

import type { IoniconName } from '@/components/icons/IonIcon';

import type { RoomActionConfirmation, RoomHostAction, RoomPlayerAction } from './RoomAction';
import { recordSlot } from './roomLookupSlot';

/** Its own icon: the review cell beside it keeps main's document icon, so no two cells match. */
const ROUND_RECORD_ICON = 'list-outline';

export interface RoundRecordActionInput {
  readonly key: string;
  readonly label: string;
  readonly testID: string;
  /** Whether the round has a publicly settled record; the key stands only then. */
  readonly hasSettledRecord: boolean;
  readonly onPress: () => void;
}

/** The table's record, open to anyone in the room. */
export function buildRoundRecordAction(input: RoundRecordActionInput): RoomPlayerAction {
  return {
    key: input.key,
    label: input.label,
    audience: 'anyone',
    icon: ROUND_RECORD_ICON,
    category: 'player',
    standing: 'available',
    opensDialog: true,
    slot: recordSlot(input.hasSettledRecord),
    testID: input.testID,
    state: { kind: 'ready', onPress: input.onPress },
  };
}

/**
 * The host's own record (昨夜信息 once read): a host sheet action that a task may still hold as a
 * move; once no task holds it, it stands in the host's record cell.
 */
export function buildRoundRecordHostAction(
  input: RoundRecordActionInput & {
    readonly icon: IoniconName;
    readonly confirmation: RoomActionConfirmation;
  },
): RoomHostAction {
  return {
    key: input.key,
    label: input.label,
    icon: input.icon,
    category: 'resource',
    confirmation: input.confirmation,
    slot: recordSlot(input.hasSettledRecord),
    testID: input.testID,
    state: { kind: 'ready', onPress: input.onPress },
  };
}
