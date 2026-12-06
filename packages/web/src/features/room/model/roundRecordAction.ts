/**
 * The round's record as a room action: 警长详情, 对局记录, and the host's 昨夜信息 once read — what
 * the table looks back at during and after the round. Every game renders it through these builders:
 * a key of the action zone's lookup bar, record cell (docs/room-action-zone-design.md §4.3), shown
 * only while the round has a publicly settled record (`hasSettledRecord`, declared by the game).
 * The manual (攻略, 笔记) stays in the menu, as does 玩法 once the round has dealt (用户 2026-12-05).
 */

import type { IoniconName } from '@/components/icons/IonIcon';

import type { RoomCommandFlight } from './hostManagementActions';
import {
  resolveCommandActionState,
  type RoomActionConfirmation,
  type RoomActionState,
  type RoomHostAction,
  type RoomPlayerAction,
} from './RoomAction';
import { type LookupCellLabel, recordSlot } from './roomLookupSlot';

/** Its own icon: the review cell beside it keeps main's document icon, so no two cells match. */
const ROUND_RECORD_ICON = 'list-outline';

interface RoundRecordKey {
  readonly key: string;
  readonly testID: string;
  /** Whether the round has a publicly settled record; the key stands only then. */
  readonly hasSettledRecord: boolean;
}

interface RoundRecordSource extends RoundRecordKey {
  readonly onPress: () => void;
}

/**
 * How the host's record key presses: a plain view, or — while reading it is what confirms it (昨夜
 * 信息 before it is read) — a room command submitted under this key's own action key, so it reads
 * the room's one flight like every command key (docs/DESIGN.md「按键」).
 */
export type RoundRecordHostPress =
  | { readonly kind: 'view'; readonly onPress: () => void }
  | {
      readonly kind: 'command';
      readonly flight: RoomCommandFlight;
      readonly onPress: (actionKey: string) => void;
    };

/** The table's record, under one short name: what its cell shows (对局记录, 警长详情). */
export interface RoundRecordActionInput<L extends string> extends RoundRecordSource {
  readonly label: L & LookupCellLabel<L>;
}

/** The table's record, open to anyone in the room. */
export function buildRoundRecordAction<L extends string>(
  input: RoundRecordActionInput<L>,
): RoomPlayerAction {
  return {
    key: input.key,
    label: input.label,
    audience: 'anyone',
    icon: ROUND_RECORD_ICON,
    category: 'player',
    standing: 'available',
    opensDialog: true,
    slot: recordSlot<L>(input.label, input.hasSettledRecord),
    testID: input.testID,
    state: { kind: 'ready', onPress: input.onPress },
  };
}

/**
 * The host's own record (昨夜信息 once read): a host sheet action that a task may still hold as a
 * move; once no task holds it, it stands in the host's record cell. Its label is the move's
 * (查看昨夜信息); the cell shows `cellLabel` (昨夜信息).
 */
export function buildRoundRecordHostAction<L extends string>(
  input: RoundRecordKey & {
    readonly label: string;
    readonly cellLabel: L & LookupCellLabel<L>;
    readonly icon: IoniconName;
    readonly confirmation: RoomActionConfirmation;
    readonly press: RoundRecordHostPress;
  },
): RoomHostAction {
  const { press } = input;
  const state: RoomActionState =
    press.kind === 'view'
      ? { kind: 'ready', onPress: press.onPress }
      : resolveCommandActionState({
          key: input.key,
          ...press.flight,
          whenIdle: { kind: 'ready', onPress: press.onPress },
        });
  return {
    key: input.key,
    label: input.label,
    icon: input.icon,
    category: 'resource',
    confirmation: input.confirmation,
    slot: recordSlot<L>(input.cellLabel, input.hasSettledRecord),
    testID: input.testID,
    state,
  };
}
