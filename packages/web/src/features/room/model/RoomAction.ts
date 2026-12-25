import type { IoniconName } from '@/components/icons/IonIcon';
import type { SubmitKey } from '@/components/keyPress';
import type { ReadingFacts } from '@/components/ReadingRows';

import type { RoomLookupSlot } from './roomLookupSlot';

export type RoomActionAudience = 'participant' | 'anyone';

export type RoomActionCategory = 'player' | 'resource' | 'host' | 'danger';

/** What a blocked action says when its owner gave no reason. */
export const ACTION_UNAVAILABLE_FALLBACK_REASON = '当前暂不可用';

export const COMMAND_IN_FLIGHT_REASON = '有操作正在提交，请稍候';

/*
 * A room key declares one of two kinds (components/keyPress.ts), by whether its own press submits
 * a room command — not by what the surface it opens does:
 * - `submit`: its press submits a room command under its own key (`commandSubmitKey`);
 * - `open`: its press opens a dialog, a page or a panel and submits nothing; the room group's work
 *   does not hold it.
 * `blocked` is the game's own reason the key cannot be pressed now (not your turn, audio playing).
 * A submit key's wait for another command of the room group is not declared here: it is read from
 * the group where the key is drawn (`resolveRoomKeyState`, roomKeyState.ts; DESIGN.md「按键」).
 */
export type RoomKeyPress =
  | { readonly kind: 'open'; readonly onPress: () => void }
  | { readonly kind: 'submit'; readonly submit: SubmitKey }
  | { readonly kind: 'blocked'; readonly reason: string | null };

/** How a room key is drawn and pressed now: its press, resolved against the room's group. */
export type RoomActionState =
  | { readonly kind: 'ready'; readonly onPress: () => void }
  | { readonly kind: 'busy' }
  | { readonly kind: 'blocked'; readonly reason: string | null };

/**
 * A confirmation an action declares instead of presenting it. The surface that renders the action
 * decides how: the action zone asks in place, the menu asks in a dialog.
 */
export interface RoomActionConfirmation {
  /** Optional illustrated heading for the in-place question. */
  readonly scene?: {
    readonly drawing: ActionDrawing;
    readonly context: string;
    readonly landscape: string;
    readonly emblem: string;
    /** The same sentence as `body`, with the consequence marked for emphasis. */
    readonly consequence?: { readonly lead: string; readonly emphasis: string };
  };
  /** The question, e.g. 「分配角色？」. */
  readonly title: string;
  /** Only an extra consequence of confirming; omitted when there is none. */
  readonly body?: string;
  readonly facts?: ReadingFacts;
  readonly tone?: 'default' | 'danger';
  /** Defaults to 「确定」, or to the action's label for a danger tone. */
  readonly confirmLabel?: string;
  /**
   * Names what the question is about when that can change while it is asked (whose turn is
   * skipped). The menu's dialog closes once its action is gone or names another subject.
   */
  readonly subject?: string;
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
  readonly drawing?: ActionDrawing;
  readonly key: string;
  readonly label: string;
  readonly icon?: IoniconName;
  readonly testID?: string;
  readonly opensDialog?: boolean;
  readonly press: RoomKeyPress;
  /**
   * The lookup bar cell a key stands in once the game no longer waits on it (the viewer's identity
   * card, the round's settled record, the review); only the shared builders of those keys write
   * it (`roomLookupSlot.ts`).
   */
  readonly slot?: RoomLookupSlot;
}

/**
 * What an action is, with its declared confirmation. When a confirmation is present,
 * the key's press is what runs after the user confirms: the action never presents a confirmation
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
  /**
   * What a host action does from the menu of a stage, which has no action zone: `abort` ends the
   * round (`buildResetToLobbyAction`), `skipTurn` ends one player's turn (`buildSkipTurnAction`).
   */
  readonly stageMenuRole?: 'abort' | 'skipTurn';
};
import type { ActionDrawing } from '@/components/ActionArt';
