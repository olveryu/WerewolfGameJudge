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
  readonly label: string;
  readonly icon?: IoniconName;
  readonly audience: RoomActionAudience;
  readonly isPending: boolean;
  readonly testID?: string;
  readonly backTestID?: string;
  readonly actions: readonly RoomPlayerAction[];
}

export interface RoomHostAction extends RoomAction {
  readonly icon: IoniconName;
  readonly stageMenuRole?: 'abort';
}
