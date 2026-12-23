/** Product-owned audio value shared by game registries and the platform player. */

import type { PlaybackSignal } from '@/platform/diagnostics/roomEvents';

/** An audio file URL (as emitted by the bundler) plus the stable cache/playback key its owning feature supplies. */
export interface AudioClip {
  readonly key: string;
  readonly url: string;
}

/** Pass media facts to the caller without exposing cue keys or URLs. */
export type PlaybackObserver = (signal: PlaybackSignal) => void;
