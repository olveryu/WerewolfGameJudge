import type { IoniconName } from '@/components/icons/IonIcon';

export type RoomActionAudience = 'participant' | 'anyone';

export type RoomActionCategory = 'player' | 'resource' | 'host' | 'danger';

export type RoomActionState =
  | { readonly kind: 'ready'; readonly onPress: () => void }
  | { readonly kind: 'busy' }
  | { readonly kind: 'blocked'; readonly reason: string | null };

/** What a blocked action says when its owner gave no reason. */
export const ACTION_UNAVAILABLE_FALLBACK_REASON = '当前暂不可用';

export const COMMAND_IN_FLIGHT_REASON = '有操作正在提交，请稍候';

/** Resolves the shared single-flight state for one command-backed action. */
export function resolveCommandActionState(input: {
  readonly key: string;
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
  readonly whenIdle: RoomActionState;
}): RoomActionState {
  if (!input.isSubmitting) return input.whenIdle;
  return input.pendingActionKey === input.key
    ? { kind: 'busy' }
    : { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON };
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

export interface RoomAction {
  readonly key: string;
  readonly label: string;
  readonly category: RoomActionCategory;
  readonly icon?: IoniconName;
  readonly testID?: string;
  readonly opensDialog?: boolean;
  /**
   * Declared confirmation. When present, `state.onPress` is what runs after the user confirms:
   * the action never presents a confirmation of its own.
   */
  readonly confirmation?: RoomActionConfirmation;
  readonly state: RoomActionState;
}

export interface RoomPlayerAction extends RoomAction {
  readonly audience: RoomActionAudience;
  readonly isPending?: boolean;
  /** Declines the step (不用技能): one of its choices, drawn as the quieter key. */
  readonly isSkip?: boolean;
}

export interface RoomPlayerActionGroup {
  /** Scoped by the game to the step it belongs to; a new scope is a new group. */
  readonly key: string;
  /** The zone's title while the group's actions stand in it. */
  readonly label: string;
  readonly audience: RoomActionAudience;
  readonly isPending: boolean;
  readonly actions: readonly RoomPlayerAction[];
}

export interface RoomHostAction extends RoomAction {
  readonly icon: IoniconName;
  readonly stageMenuRole?: 'abort';
}
