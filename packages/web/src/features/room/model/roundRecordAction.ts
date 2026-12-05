/**
 * The round's record as a room action: 警长详情, 对局记录 — what the table looks back at during and
 * after the round. Every game renders it through this one builder as a reference (`standing:
 * 'reference'`): a secondary key in the action zone, open to anyone in the room; the manual (玩法, 攻略,
 * 笔记) stays in the menu (用户 2026-12-05). While the zone is hidden or held by an interaction the
 * menu carries it (added in implementation, awaiting the user's call).
 */

import type { RoomPlayerAction } from './RoomAction';

const ROUND_RECORD_ICON = 'document-text-outline';

export interface RoundRecordActionInput {
  readonly key: string;
  readonly label: string;
  readonly testID: string;
  readonly onPress: () => void;
}

export function buildRoundRecordAction(input: RoundRecordActionInput): RoomPlayerAction {
  return {
    key: input.key,
    label: input.label,
    audience: 'anyone',
    icon: ROUND_RECORD_ICON,
    category: 'player',
    standing: 'reference',
    opensDialog: true,
    testID: input.testID,
    state: { kind: 'ready', onPress: input.onPress },
  };
}
