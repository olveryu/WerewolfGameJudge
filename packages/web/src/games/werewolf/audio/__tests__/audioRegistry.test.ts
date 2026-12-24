import { WEREWOLF_STEP_AUDIO_DECLARATIONS } from '@game-judge/game-engine/games/werewolf/public';

import {
  getWerewolfPreloadAudio,
  MissingWerewolfAudioError,
  resolveWerewolfBeginningAudio,
  resolveWerewolfEndingAudio,
} from '@/games/werewolf/audio/audioRegistry';

describe('Werewolf audio registry', () => {
  it('resolves every audio key declared by a role or shared step', () => {
    for (const declaration of WEREWOLF_STEP_AUDIO_DECLARATIONS) {
      const { begin, end } = declaration;
      if (begin !== null) {
        expect(() => resolveWerewolfBeginningAudio(begin)).not.toThrow();
      }
      if (end !== null) {
        expect(() => resolveWerewolfEndingAudio(end)).not.toThrow();
      }
    }
  });

  it('resolves role, seer-label, and step-specific narration keys', () => {
    expect(resolveWerewolfBeginningAudio('wolf').key).toBe('role_begin_wolf');
    expect(resolveWerewolfEndingAudio('seer_1').key).toBe('role_end_seer_1');
    expect(resolveWerewolfBeginningAudio('piperHypnotizedReveal').key).toBe(
      'role_begin_piperHypnotizedReveal',
    );
  });

  it('uses the seer narration declared by both seer variants when preloading', () => {
    const seerAudio = resolveWerewolfBeginningAudio('seer');
    const seerEndAudio = resolveWerewolfEndingAudio('seer');
    for (const role of ['mirrorSeer', 'drunkSeer'] as const) {
      const clips = getWerewolfPreloadAudio([role]);
      expect(clips.find((clip) => clip.key === `role_begin_${role}`)?.url).toBe(seerAudio.url);
      expect(clips.find((clip) => clip.key === `role_end_${role}`)?.url).toBe(seerEndAudio.url);
    }
  });

  it('fails fast when the engine emits an unregistered narration key', () => {
    expect(() => resolveWerewolfBeginningAudio('unknown')).toThrow(MissingWerewolfAudioError);
    expect(() => resolveWerewolfBeginningAudio('unknown')).toThrow(
      '[FAIL-FAST] Missing Werewolf beginning audio for unknown',
    );
    expect(() => resolveWerewolfEndingAudio('unknown')).toThrow(MissingWerewolfAudioError);
  });

  it('preloads night clips and deduplicates repeated role clips', () => {
    const clips = getWerewolfPreloadAudio(['wolf', 'villager', 'wolf']);

    expect(clips.map((clip) => clip.key)).toEqual([
      'night',
      'night_end',
      'role_begin_wolf',
      'role_end_wolf',
    ]);
  });

  it('includes later cues and the shared attack even without a plain wolf', () => {
    const urls = getWerewolfPreloadAudio(['piper', 'wolfKing']).map(({ url }) => url);
    expect(urls).toContain(resolveWerewolfBeginningAudio('piperHypnotizedReveal').url);
    expect(urls).toContain(resolveWerewolfBeginningAudio('wolf').url);
  });
});
