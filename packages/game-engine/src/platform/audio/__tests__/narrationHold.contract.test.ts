/**
 * Contract tests for the shared narration hold.
 *
 * Pins the rule every narrated game applies at its decide entry: a
 * held command gets the game's reason verbatim while playback runs,
 * an exempt command always passes to its own gates, nothing is held
 * once the gate is open, and the verdict reads only `isAudioPlaying`
 * (pending queue contents never hold a command on their own).
 */

import { describe, expect, it } from 'vitest';

import type { AudioQueueSlice } from '../audioQueue';
import { guardNarrationHold, type NarrationHoldPolicy } from '../narrationHold';

type ProbeCommand = 'demo.play' | 'demo.audio.ack';

const POLICY: NarrationHoldPolicy<ProbeCommand> = {
  'demo.play': 'held',
  'demo.audio.ack': 'exempt',
};

const PLAYING: Pick<AudioQueueSlice, 'isAudioPlaying'> = { isAudioPlaying: true };
const IDLE: Pick<AudioQueueSlice, 'isAudioPlaying'> = { isAudioPlaying: false };

describe('narration hold contract', () => {
  it('refuses a held command with the injected reason while playback runs', () => {
    expect(guardNarrationHold(PLAYING, 'demo.play', POLICY, 'demo_audio_playing')).toBe(
      'demo_audio_playing',
    );
  });

  it('passes an exempt command while playback runs', () => {
    expect(guardNarrationHold(PLAYING, 'demo.audio.ack', POLICY, 'demo_audio_playing')).toBeNull();
  });

  it('holds nothing once the gate is open', () => {
    expect(guardNarrationHold(IDLE, 'demo.play', POLICY, 'demo_audio_playing')).toBeNull();
    expect(guardNarrationHold(IDLE, 'demo.audio.ack', POLICY, 'demo_audio_playing')).toBeNull();
  });

  it('reads only isAudioPlaying: a pending queue alone does not hold', () => {
    const queuedNotPlaying: AudioQueueSlice = {
      pendingAudioEffects: [{ audioKey: 'night' }],
      isAudioPlaying: false,
      audioBatchId: 1,
    };
    expect(
      guardNarrationHold(queuedNotPlaying, 'demo.play', POLICY, 'demo_audio_playing'),
    ).toBeNull();
  });

  it('reads only isAudioPlaying: playback with an empty queue still holds', () => {
    const playingNoQueue: AudioQueueSlice = {
      pendingAudioEffects: [],
      isAudioPlaying: true,
      audioBatchId: 1,
    };
    expect(guardNarrationHold(playingNoQueue, 'demo.play', POLICY, 'demo_audio_playing')).toBe(
      'demo_audio_playing',
    );
  });
});
