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
