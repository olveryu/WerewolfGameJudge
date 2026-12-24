/** Avalon's music-settings preview: the night narration. */
import { resolveAvalonBeginningAudio } from '@/games/avalon/audio/avalonAudioRegistry';
import type { GameAudioPreviewFactory } from '@/games/model/GameAudioPreview';

export const createAvalonAudioPreview: GameAudioPreviewFactory = (audioService) => {
  const clip = resolveAvalonBeginningAudio('night');
  return {
    url: clip.url,
    label: '试听阿瓦隆音效',
    play: () => audioService.playClip(clip),
    stop: () => audioService.stop(),
  };
};
