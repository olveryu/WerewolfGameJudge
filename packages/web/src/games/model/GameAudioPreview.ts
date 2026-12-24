/** Game-owned audio preview offered on the music settings page. */
import type { AudioPreviewPlayback } from '@/services/infra/AudioService';

export interface GameAudioPreview {
  readonly url: string;
  readonly label: string;
  readonly play: () => Promise<void>;
  readonly stop: () => void;
}

/** A game's lazily loaded preview entry, bound to the page's audio service. */
export type GameAudioPreviewFactory = (audioService: AudioPreviewPlayback) => GameAudioPreview;
