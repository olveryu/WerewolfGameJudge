/** Game-neutral player action models and shared player-facing copy. */

import type { SettleOutcome, SettleSubmissionKind } from './formatCountdown';
import type { NightStepProgress } from './nightProgress';
import {
  type RoomActionAudience,
  type RoomPlayerAction,
  type RoomPlayerActionGroup,
  viewConfirmation,
} from './RoomAction';
import { identitySlot, type LookupCellLabel } from './roomLookupSlot';
import { isEffectiveRoomParticipant, type RoomViewer } from './RoomViewer';

/** Status message shown while narration audio plays. */
export const AUDIO_WAITING_LABEL = '语音播报中…';

/**
 * The lobby hint shown to a participating non-host player while the host has
 * not started the game yet: 「等待房主开始游戏」. One source for the
 * gating predicate and the copy so the bottom info line cannot drift
 * per game.
 */
export function buildLobbyHostStartMessage(input: {
  readonly isLobby: boolean;
  readonly viewer: RoomViewer;
}): string | null {
  return input.isLobby && !input.viewer.isHost && isEffectiveRoomParticipant(input.viewer, null)
    ? '等待房主开始游戏'
    : null;
}

/**
 * The ended-phase hint shown to a participating non-host player while the host
 * decides between a rematch and returning to the lobby. The copy is
 * DrawGuess's ended view sentence, kept as the single source so every
 * game's ended phase waits on the host in the same words.
 */
const ENDED_WAITING_MESSAGE = '等待房主操作';

export function buildEndedWaitingMessage(input: {
  readonly isEnded: boolean;
  readonly viewer: RoomViewer;
}): string | null {
  return input.isEnded && !input.viewer.isHost && isEffectiveRoomParticipant(input.viewer, null)
    ? ENDED_WAITING_MESSAGE
    : null;
}

/**
 * The waiting sentence for a stepped phase (a night sequence), built
 * from the very progress object that feeds the bottom progress row so
 * the sentence and the row can never disagree about the current step:
 * a non-actor is told whose action the room is waiting for.
 */
export function buildStepActorWaitingMessage(progress: NightStepProgress | null): string | null {
  return progress === null || progress.label === '' ? null : `正在等待 ${progress.label} 行动`;
}

/**
 * The player sentence for a failed word preparation: the game's own
 * failure reason (its content — word games report distinct reasons)
 * plus the shared wait object, the host who must handle it. Each game
 * fills in its reason and the host action its flow offers.
 */
export function buildPreparationFailureMessage(input: {
  readonly reason: string;
  readonly hostAction: string;
}): string {
  return `${input.reason}，等待房主${input.hostAction}`;
}

/** Canonical label of the view-identity action where the game's own word for it is 身份. */
export const VIEW_IDENTITY_LABEL = '查看身份';

/**
 * The view-identity action definition: the one player command whose
 * execution (role card modal + viewed submission) already runs through
 * the shared viewing flow. What remained per game was the definition —
 * label, audience visibility, handler — re-assembled at every surface.
 * A surface resolves the definition once, then renders it in its own
 * form (bottom button, stage-area button, static layout entry). The
 * label is the game's own content （查看身份 / 查看词卡 / 查看题目 …);
 * visibility is the game's own audience predicate, evaluated by the
 * caller (seated-only, phase-gated, control-state-gated …).
 */
export interface RoomViewIdentityAction {
  readonly label: string;
  /** Shows the content. The action declares its question; this runs once the viewer agrees. */
  readonly onPress: () => void;
  /** Only an extra consequence of viewing now, shown under the question. */
  readonly prompt?: string;
  /** False for public content, which opens without a question. Defaults to true. */
  readonly asksFirst?: boolean;
}

export function resolveViewIdentityAction(input: {
  readonly isVisible: boolean;
  readonly label: string;
  readonly onPress: () => void;
  readonly asksFirst?: boolean;
}): RoomViewIdentityAction | null {
  if (!input.isVisible) return null;
  return {
    label: input.label,
    onPress: input.onPress,
    ...(input.asksFirst === undefined ? {} : { asksFirst: input.asksFirst }),
  };
}

interface RoomPrivateViewSurface {
  readonly key: string;
  readonly audience: RoomActionAudience;
  readonly testID?: string;
  /**
   * `awaited` while the game waits for the viewer to look (the viewing stage); `emphasized` for a
   * private view the room keeps prominent whatever it reveals (狼人杀白天个人查看, 用户
   * 2026-12-05 20:00).
   */
  readonly standing: 'awaited' | 'available' | 'emphasized';
}

/**
 * Builds a resolved private view: the viewer's own information, asked first (先问再看) unless
 * `asksFirst` is false. A hidden action is expressed by resolving to null. It is an open key: it
 * opens the view and submits nothing (an acknowledgement inside the view is that view's own
 * submit key), so it is always pressable. It is the viewer's own move (狼人杀白天「查看负伤状态」,
 * 用户 2026-12-05 19:46「得放按钮区，他很重要的」): a key of the zone's upper tier, weighed by its
 * standing. The viewer's identity card is the one private view with a lookup cell
 * (`buildViewIdentityButton`).
 */
export function buildPrivateViewButton(
  action: RoomViewIdentityAction,
  surface: RoomPrivateViewSurface,
): RoomPlayerAction {
  const base = {
    key: surface.key,
    label: action.label,
    audience: surface.audience,
    icon: 'eye-outline',
    category: 'player',
    // 先问再看: the surface showing the action asks — in place in the action zone, in a dialog
    // from the menu.
    ...(action.asksFirst === false
      ? {}
      : { confirmation: viewConfirmation(action.label, action.prompt) }),
    standing: surface.standing,
    ...(surface.testID !== undefined ? { testID: surface.testID } : {}),
  } as const;
  return { ...base, press: { kind: 'open', onPress: action.onPress } };
}

/**
 * Builds the viewer's identity card (查看身份 / 查看词卡 / 查看题目 …): awaited while the game
 * waits for the viewer to look, then a key of the lookup bar's identity cell for the rest of the
 * round (docs/room-action-zone-design.md §4.3). The cell shows `cellLabel`; `cellDetail` (the seat a
 * takeover names, 12号) follows it in the cell's accessible name, never in the cell. The action's own
 * label is its name in the step and the menu.
 */
export function buildViewIdentityButton<L extends string>(
  action: RoomViewIdentityAction,
  surface: RoomPrivateViewSurface & {
    readonly cellLabel: L & LookupCellLabel<L>;
    readonly cellDetail: string | null;
  },
): RoomPlayerAction {
  return {
    ...buildPrivateViewButton(action, surface),
    slot: identitySlot<L>(surface.cellLabel, surface.cellDetail),
  };
}

/**
 * An armed settle countdown, as data: every participant has submitted and the step settles at
 * `deadlineAt`. The action zone draws it beside the keys that change the submission; the status
 * bar shows only progress.
 */
export interface RoomSettleCountdown {
  readonly deadlineAt: number;
  readonly kind: SettleSubmissionKind;
  readonly outcome: SettleOutcome;
}

export interface RoomPlayerActionModel {
  readonly message: string | null;
  readonly progress: NightStepProgress | null;
  readonly actions: readonly RoomPlayerAction[];
  readonly group: RoomPlayerActionGroup | null;
  /** The armed settle countdown of the step these keys submit to; absent or null when none. */
  readonly settleCountdown?: RoomSettleCountdown | null;
}

/** True when the model carries no message, no progress and no action. */
export function isRoomPlayerActionModelEmpty(model: RoomPlayerActionModel): boolean {
  return (
    (model.message === null || model.message.length === 0) &&
    model.progress === null &&
    model.actions.length === 0 &&
    model.group === null
  );
}
