/**
 * Narration hold — the one rule every narrated game applies at its
 * decide entry: while narration plays, the table waits.
 *
 * Each game classifies its whole command vocabulary in a
 * `NarrationHoldPolicy` (a `Record` over its command types, so a new
 * command does not compile until it is classified). `held` commands
 * are refused with the game's own reason while `isAudioPlaying`;
 * `exempt` commands are not table actions and pass through to their
 * own gates. Holding is the default: a game exempts a command only
 * when it is the narration's own control (`audio.ack`), a seated
 * player's account data (`room.profile.update`), or a system-channel
 * command whose own guards already wait for playback.
 *
 * The hold runs before every game rule, so its reason wins over phase
 * and actor reasons while narration plays. It is the only place a
 * narrated game refuses a command for playback; the shared step
 * mechanism only pauses progression while narration plays.
 *
 * The verdict reads only `isAudioPlaying`: queue contents, phase, and
 * status are each game's own gates, sequenced after the hold.
 */

import type { AudioQueueSlice } from './audioQueue';

export type NarrationHold = 'held' | 'exempt';

export type NarrationHoldPolicy<TCommandType extends string> = Readonly<
  Record<TCommandType, NarrationHold>
>;

/**
 * Returns `reason` when `commandType` is held and narration is
 * playing, or `null` when the command may proceed to its own gates.
 */
export function guardNarrationHold<TCommandType extends string, TReason extends string>(
  slice: Pick<AudioQueueSlice, 'isAudioPlaying'>,
  commandType: TCommandType,
  policy: NarrationHoldPolicy<TCommandType>,
  reason: TReason,
): TReason | null {
  if (policy[commandType] === 'exempt') return null;
  return slice.isAudioPlaying ? reason : null;
}
