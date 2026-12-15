/**
 * The one client audio-playback lock for room surfaces.
 *
 * Narration audio is a chassis mechanism: while it plays, every
 * state-changing flow control must render disabled and its press must
 * be unreachable — in every phase, night steps and the day / ended
 * announcement window alike. An action counts as read-only only when
 * it sends no server command, writes no flow progress and starts no
 * capture or share; which actions meet that test is each game's own
 * content, so each game declares its exemption list where it
 * assembles its model.
 *
 * The predicate is the single source every consumer reads (interaction
 * policy gates, seat greying, the room shell's action-zone collapse, and
 * the host-management combinator below), so the lock cannot drift per
 * surface the way per-surface copies of the expression did. Shared steps
 * read `isNarrationSuspended`, which extends the lock to the host's
 * unanswered resume gate; no game passes its own suspension flag. The host
 * task card carries no handler of its own: it resolves the sheet
 * action its task references, so locking the sheet action locks the
 * task body as well.
 */

import type { RoomHostAction } from './RoomAction';
import type { RoomHostManagementModel } from './RoomHostManagement';

/** The one disabled reason shown on actions held by the audio playback lock. */
export const AUDIO_PLAYBACK_LOCK_REASON = '语音播报中，请稍候';

/** Whether the audio playback lock is engaged, given the room's playback flag. */
export function isAudioPlaybackLocked(isAudioPlaying: boolean): boolean {
  return isAudioPlaying;
}

/** The room's narration state, as the shared step controls receive it from each game. */
export interface RoomNarrationState {
  readonly isAudioPlaying: boolean;
  /**
   * The host's post-rejoin resume gate is open (`useRoomAudioResume` `isDue`): the interrupted
   * narration has not replayed yet, so the step it narrates has not been asked for.
   */
  readonly isResumeDue: boolean;
}

/**
 * Whether narration holds the room's step actions: playback runs, or the host's resume gate is
 * still unanswered. The one suspension predicate behind every shared step key and seat pick.
 */
export function isNarrationSuspended(narration: RoomNarrationState): boolean {
  return isAudioPlaybackLocked(narration.isAudioPlaying) || narration.isResumeDue;
}

export interface AudioPlaybackLockInput {
  readonly isAudioPlaying: boolean;
  /** Keys of read-only actions that stay enabled while the lock is engaged. */
  readonly exemptActionKeys: ReadonlySet<string>;
}

function lockAction(action: RoomHostAction, exemptActionKeys: ReadonlySet<string>): RoomHostAction {
  if (action.press.kind === 'blocked' || exemptActionKeys.has(action.key)) return action;
  return { ...action, press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON } };
}

/**
 * Apply the audio playback lock to an assembled host-management model.
 *
 * While audio plays, every non-exempt action is flipped to disabled
 * with the one lock reason; the press handler drops with the enabled
 * branch, so the press is unreachable, not just greyed — on both
 * render surfaces of the model (collapsed console and expanded panel).
 * The task is not rewritten: it references sheet actions, and the
 * card renders the locked action's disabled state and reason.
 * Already-disabled actions keep their own reason, exempt actions pass
 * through untouched, and when audio is idle the model is returned
 * as-is. Games call this once at their host-management factory exit.
 */
export function applyAudioPlaybackLock(
  model: RoomHostManagementModel,
  input: AudioPlaybackLockInput,
): RoomHostManagementModel;
export function applyAudioPlaybackLock(
  model: RoomHostManagementModel | null,
  input: AudioPlaybackLockInput,
): RoomHostManagementModel | null;
export function applyAudioPlaybackLock(
  model: RoomHostManagementModel | null,
  input: AudioPlaybackLockInput,
): RoomHostManagementModel | null {
  if (model === null || !isAudioPlaybackLocked(input.isAudioPlaying)) return model;
  return {
    ...model,
    actions: model.actions.map((action) => lockAction(action, input.exemptActionKeys)),
  };
}
