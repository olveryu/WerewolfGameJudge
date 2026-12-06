import type { IoniconName } from '@/components/icons/IonIcon';
import { resolveKeyPressState } from '@/components/keyPress';

import type { RoomLookupSlot } from './roomLookupSlot';

export type RoomActionAudience = 'participant' | 'anyone';

export type RoomActionCategory = 'player' | 'resource' | 'host' | 'danger';

export type RoomActionState =
  | { readonly kind: 'ready'; readonly onPress: () => void }
  | { readonly kind: 'busy' }
  | { readonly kind: 'blocked'; readonly reason: string | null };

/** What a blocked action says when its owner gave no reason. */
export const ACTION_UNAVAILABLE_FALLBACK_REASON = '当前暂不可用';

export const COMMAND_IN_FLIGHT_REASON = '有操作正在提交，请稍候';

/**
 * What a command-backed action does when no command is in flight: when ready, `onPress` is handed
 * the action's `key` as the `actionKey` it submits with (one source, so the submission always
 * names the key that started it and that key shows busy).
 */
export type RoomCommandIdleState =
  | { readonly kind: 'ready'; readonly onPress: (actionKey: string) => void }
  | Exclude<RoomActionState, { readonly kind: 'ready' }>;

/** Resolves the shared single-flight state for one command-backed action. */
export function resolveCommandActionState(input: {
  readonly key: string;
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
  readonly whenIdle: RoomCommandIdleState;
}): RoomActionState {
  const press = resolveKeyPressState(
    { inFlight: input.isSubmitting, pendingKey: input.pendingActionKey },
    input.key,
  );
  if (press.loading) return { kind: 'busy' };
  if (press.disabled) return { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON };
  const { whenIdle } = input;
  if (whenIdle.kind !== 'ready') return whenIdle;
  return { kind: 'ready', onPress: () => whenIdle.onPress(input.key) };
}

/*
 * A room key's state comes from one of three declarations, so each key says what it is and the
 * model is the only owner of the room's single flight (docs/room-action-zone-design.md §4.3):
 * - `resolveCommandActionState`: the key submits a room command under its own key — busy while
 *   that command runs, blocked while another does;
 * - `resolveHeldOpenerState`: the key opens a surface whose own keys submit — held while any
 *   command runs;
 * - `viewActionState`: the key submits nothing — no command ever holds it.
 * Production code never writes a bare `{ kind: 'ready' }` key state (ESLint
 * ROOM_KEY_STATE_SELECTORS), so a command key cannot skip the flight by omission.
 */

/** The state of a key that submits nothing (it opens a dialog, a page or a panel): always ready. */
export function viewActionState(onPress: () => void): RoomActionState {
  return { kind: 'ready', onPress };
}

/**
 * The state of a key that only opens a surface — it submits nothing under its own key, so it is
 * never busy — and that its game holds while any room command runs (a private view whose
 * acknowledgement is a command, a picker opened mid-step): blocked with the in-flight reason, else
 * ready.
 */
export function resolveHeldOpenerState(
  isSubmitting: boolean,
  onPress: () => void,
): RoomActionState {
  return isSubmitting
    ? { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON }
    : { kind: 'ready', onPress };
}

/**
 * A confirmation an action declares instead of presenting it. The surface that renders the action
 * decides how: the action zone asks in place, the menu asks in a dialog.
 */
export interface RoomActionConfirmation {
  /** The question, e.g. 「分配角色？」. */
  readonly title: string;
  /** Only an extra consequence of confirming; omitted when there is none. */
  readonly body?: string;
  readonly tone?: 'default' | 'danger';
  /** Defaults to 「确定」, or to the action's label for a danger tone. */
  readonly confirmLabel?: string;
}

/**
 * The confirmation of an action that shows private or spoiling information: ask first, then show
 * (先问再看). The question is the action's label with a question mark; the confirm key reads 查看.
 *
 * @param label the action's label, e.g. 「查看身份」
 * @param body only an extra consequence of viewing now; omitted when there is none
 */
export function viewConfirmation(label: string, body?: string): RoomActionConfirmation {
  return {
    title: label.endsWith('？') ? label : `${label}？`,
    ...(body === undefined ? {} : { body }),
    confirmLabel: '查看',
  };
}

interface RoomActionBase {
  readonly key: string;
  readonly label: string;
  readonly icon?: IoniconName;
  readonly testID?: string;
  readonly opensDialog?: boolean;
  readonly state: RoomActionState;
  /**
   * The lookup bar cell a key stands in once the game no longer waits on it (the viewer's identity
   * card, the round's settled record, the review); only the shared builders of those keys write
   * it (`roomLookupSlot.ts`).
   */
  readonly slot?: RoomLookupSlot;
}

/**
 * What an action is, with its declared confirmation. When a confirmation is present,
 * `state.onPress` is what runs after the user confirms: the action never presents a confirmation
 * of its own. A destructive action is the entry to a confirmed step, so its confirmation is part
 * of its type.
 */
export type RoomActionKind =
  | {
      readonly category: Exclude<RoomActionCategory, 'danger'>;
      readonly confirmation?: RoomActionConfirmation;
    }
  | { readonly category: 'danger'; readonly confirmation: RoomActionConfirmation };

export type RoomAction = RoomActionBase & RoomActionKind;

/**
 * What the game asks of the viewer with an action: `awaited`, the one thing it waits for;
 * `decline`, not acting (不用技能, 放弃袭击); `available`, pressable any time without the game
 * waiting (查看身份); `emphasized`, available and important, yet not what the game waits for
 * (报名上警). The action zone draws it by a table, never by counting keys; where a key stands is
 * its `slot`, not its standing.
 */
export type RoomPlayerStanding = 'awaited' | 'decline' | 'available' | 'emphasized';

export type RoomPlayerAction = RoomAction & {
  readonly audience: RoomActionAudience;
  readonly standing: RoomPlayerStanding;
};

export interface RoomPlayerActionGroup {
  /** Scoped by the game to the step it belongs to; a new scope is a new group. */
  readonly key: string;
  /** The zone's title while the group's actions stand in it. */
  readonly label: string;
  readonly audience: RoomActionAudience;
  readonly isPending: boolean;
  readonly actions: readonly RoomPlayerAction[];
}

export type RoomHostAction = RoomAction & {
  readonly icon: IoniconName;
  readonly stageMenuRole?: 'abort';
};
