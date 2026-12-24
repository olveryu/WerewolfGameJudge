/** Werewolf's music-settings preview: the wolf opening narration. */
import type { GameAudioPreviewFactory } from '@/games/model/GameAudioPreview';
import { resolveWerewolfBeginningAudio } from '@/games/werewolf/audio/audioRegistry';

export const createWerewolfAudioPreview: GameAudioPreviewFactory = (audioService) => {
  const clip = resolveWerewolfBeginningAudio('wolf');
  return {
    url: clip.url,
    label: '试听狼人杀音效',
    play: () => audioService.playClip(clip),
    stop: () => audioService.stop(),
  };
};
