import type { IoniconName } from '@/components/icons/IonIcon';
import { type KeyGroup, resolveSubmitKey } from '@/components/keyGroup';
import { KeyLook, type SubmitKey } from '@/components/keyPress';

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
 * - `open`: its press opens a dialog, a page or a panel and submits nothing; always pressable.
 * `blocked` is the game's own reason the key cannot be pressed now (not your turn, audio playing).
 * Nothing in a game says a key waits for another command: that is read from the room's key group
 * where the key is drawn (`resolveRoomKeyState`), and nowhere else (docs/room-action-zone-design.md
 * §4.3).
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

/** A room submit key's drawn state for a busy or held look (keyPress.ts table); idle is ready. */
const SUBMIT_KEY_STATES: ReadonlyMap<KeyLook, RoomActionState> = new Map([
  [KeyLook.busy, { kind: 'busy' }],
  [KeyLook.held, { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON }],
]);

/**
 * Resolves a room key against the room's key group: an open key is ready, a blocked key keeps its
 * reason, and a submit key takes its look from the one table (busy: its own command runs; held:
 * another does, blocked with the in-flight reason; idle: ready, pressing it starts its command).
 * The one place a room key's in-flight state is derived; only the room's renderers call it, with
 * the group read from `RoomShell`'s provider.
 */
export function resolveRoomKeyState(commands: KeyGroup, press: RoomKeyPress): RoomActionState {
  switch (press.kind) {
    case 'open':
      return { kind: 'ready', onPress: press.onPress };
    case 'blocked':
      return press;
    case 'submit': {
      const key = resolveSubmitKey(commands, press.submit);
      const { onClick } = key;
      if (onClick === undefined) {
        throw new Error(`[FAIL-FAST] room submit key "${press.submit.label}" has no press`);
      }
      return SUBMIT_KEY_STATES.get(key.look) ?? { kind: 'ready', onPress: onClick };
    }
  }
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
  readonly stageMenuRole?: 'abort';
};
