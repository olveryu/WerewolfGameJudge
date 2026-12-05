/**
 * The pack's two sounds, synthesized on the shared AudioContext — the code is the
 * asset's reproducible source: the tear (band-passed noise) and, when the top card is legendary
 * or above, a rising chime. They play at the app's game-audio volume (settings), with no switch
 * of their own; the tear is started inside the opening gesture, which is where the shared context
 * may be created and resumed.
 */
import { audioSettings } from '@/features/settings/audioSettings';
import {
  createAudioContext,
  ensureAudioContextRunning,
} from '@/services/infra/audio/AudioContextOwner';
import { gachaLog } from '@/utils/logger';

const TEAR_SECONDS = 0.3;
const TEAR_HZ = 2600;
const TEAR_GAIN = 0.35;
const CHIME_HZ = [659.25, 783.99, 987.77, 1318.5] as const;
const CHIME_STEP_SECONDS = 0.07;
const CHIME_GAIN = 0.1;
const CHIME_DECAY_SECONDS = 0.7;

type PackSound = 'tear' | 'chime';

function render(context: AudioContext, sound: PackSound, volume: number): void {
  const start = context.currentTime;
  if (sound === 'tear') {
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * TEAR_SECONDS),
      context.sampleRate,
    );
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) {
      samples[index] = (Math.random() * 2 - 1) * (1 - index / samples.length) ** 2;
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = TEAR_HZ;
    gain.gain.value = TEAR_GAIN * volume;
    source.connect(filter).connect(gain).connect(context.destination);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(start);
    return;
  }
  CHIME_HZ.forEach((hz, index) => {
    const at = start + index * CHIME_STEP_SECONDS;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(CHIME_GAIN * volume, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, at + CHIME_DECAY_SECONDS);
    oscillator.connect(gain).connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(at);
    oscillator.stop(at + CHIME_DECAY_SECONDS + 0.1);
  });
}

/** Plays `sound` at the game-audio volume; silent at volume 0 or when audio is unavailable. */
export function playPackSound(sound: PackSound): void {
  const volume = audioSettings.getSnapshot().gameAudioVolume;
  if (volume <= 0) return;
  const context = createAudioContext();
  if (context === null) {
    gachaLog.warn('Pack sound: audio is unavailable', { sound });
    return;
  }
  void ensureAudioContextRunning().then((running) => {
    if (running) render(context, sound, volume);
    else gachaLog.warn('Pack sound: audio context is not running', { sound });
  });
}
