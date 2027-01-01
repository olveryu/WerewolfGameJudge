/**
 * Avalon's BGM lifecycle mapping driven through the shared `useRoomBgmControl`: automatic during
 * the night and its dawn tail, manual during the day, off in the lobby, identity viewing and the
 * end. Shared semantics (mount, unmount, host loss, logging) are pinned in the shared hook's test.
 */

import { AVALON_PHASES, type AvalonPhaseKind } from '@game-judge/game-engine/games/avalon/public';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { BGM_TRACKS } from '@/features/product/model/BgmCatalog';
import { useRoomBgmControl } from '@/features/room/audio/useRoomBgmControl';
import { audioSettings } from '@/features/settings/audioSettings';
import { createFakeBgm } from '@/test-utils/fakeBgm';

import type { AvalonAudioRuntime } from '../../../audio/AvalonAudioPlayer';
import { resolveAvalonBgmLifecycle } from '../useAvalonAudioOrchestration';

function createAudio() {
  return {
    playEffect: vi.fn(async () => undefined),
    preload: vi.fn(),
    stopNarration: vi.fn(),
    ...createFakeBgm(),
    setBgmVolume: vi.fn(),
    setGameAudioVolume: vi.fn(),
  } satisfies AvalonAudioRuntime;
}

let audio = createAudio();
const logger = { info: vi.fn() };

interface MusicProps {
  readonly phase: AvalonPhaseKind;
  readonly isAudioPlaying: boolean;
}

function renderMusic(initialProps: MusicProps) {
  return renderHook(
    ({ phase, isAudioPlaying }: MusicProps) =>
      useRoomBgmControl({
        audio,
        isHost: true,
        lifecycle: resolveAvalonBgmLifecycle({ phase, isAudioPlaying }),
        room: { roomCode: 'ABCD', roomId: 'a'.repeat(64), gameType: 'avalon' },
        logger,
      }),
    { initialProps },
  );
}

beforeEach(() => {
  audio = createAudio();
  audioSettings.setBgmEnabled(true);
  audioSettings.setBgmTrack('random');
  audioSettings.setBgmVolume(0.3);
  audioSettings.setGameAudioVolume(0.8);
});

afterEach(() => {
  localStorage.clear();
});

const allTrackUrls = () => BGM_TRACKS.map((entry) => entry.url);

it('starts at night, keeps a manual pause through the dawn tail, and stops on return to lobby', () => {
  const { result, rerender, unmount } = renderMusic({ phase: 'viewing', isAudioPlaying: false });
  expect(audio.startBgm).not.toHaveBeenCalled();
  rerender({ phase: 'night', isAudioPlaying: true });
  expect(result.current.isBgmPlaying).toBe(true);
  expect(audio.startBgm).toHaveBeenCalledWith(allTrackUrls(), expect.any(Function));
  expect(audio.setBgmVolume).toHaveBeenCalledWith(0.3);
  act(() => result.current.stopBgm());
  rerender({ phase: 'vote', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(false);
  expect(audio.startBgm).toHaveBeenCalledTimes(1);
  act(() => result.current.playBgm());
  rerender({ phase: 'lobby', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(false);
  audio.stopBgm.mockClear();
  unmount();
  expect(audio.stopBgm).toHaveBeenCalledTimes(1);
});

it('plays through the dawn tail, stops on the dawn ack, and never auto-plays during the day', () => {
  const { result, rerender } = renderMusic({ phase: 'viewing', isAudioPlaying: false });
  rerender({ phase: 'night', isAudioPlaying: true });
  expect(result.current.isBgmPlaying).toBe(true);
  // The engine advances to nominate before night_end is acked: still the auto window.
  rerender({ phase: 'nominate', isAudioPlaying: true });
  expect(result.current.isBgmPlaying).toBe(true);
  expect(audio.startBgm).toHaveBeenCalledTimes(1);
  // Dawn ack: the lifecycle leaves auto, the control syncs to the stopped player.
  audio.stopBgm.mockClear();
  rerender({ phase: 'nominate', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(false);
  expect(audio.stopBgm).toHaveBeenCalledTimes(1);
  // Day phases are manual-only: no auto start, and a host start survives phase changes.
  rerender({ phase: 'vote', isAudioPlaying: false });
  expect(audio.startBgm).toHaveBeenCalledTimes(1);
  act(() => result.current.playBgm());
  audio.stopBgm.mockClear();
  rerender({ phase: 'voteResult', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(true);
  expect(audio.stopBgm).not.toHaveBeenCalled();
  rerender({ phase: 'quest', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(true);
  expect(audio.stopBgm).not.toHaveBeenCalled();
  // Leaving play stops the manual session too.
  rerender({ phase: 'ended', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(false);
  expect(audio.stopBgm).toHaveBeenCalledTimes(1);
});

it('waits for terminal narration to finish before stopping music', () => {
  const { result, rerender } = renderMusic({ phase: 'viewing', isAudioPlaying: false });
  rerender({ phase: 'night', isAudioPlaying: true });
  expect(result.current.isBgmPlaying).toBe(true);
  rerender({ phase: 'ended', isAudioPlaying: true });
  expect(result.current.isBgmPlaying).toBe(true);
  rerender({ phase: 'ended', isAudioPlaying: false });
  expect(result.current.isBgmPlaying).toBe(false);
});

it('maps every engine phase to its lifecycle, and pending narration to auto', () => {
  const expected = {
    lobby: 'off',
    viewing: 'off',
    night: 'auto',
    nominate: 'manual',
    vote: 'manual',
    voteResult: 'manual',
    quest: 'manual',
    questResult: 'manual',
    lady: 'manual',
    assassin: 'manual',
    ended: 'off',
  } as const;
  for (const kind of AVALON_PHASES) {
    expect(resolveAvalonBgmLifecycle({ phase: kind, isAudioPlaying: false })).toBe(expected[kind]);
    expect(resolveAvalonBgmLifecycle({ phase: kind, isAudioPlaying: true })).toBe('auto');
  }
});

it('keeps the host manual music playing from quest through questResult into the next nominate', () => {
  const { result, rerender } = renderMusic({ phase: 'vote', isAudioPlaying: false });
  act(() => result.current.playBgm());
  audio.stopBgm.mockClear();
  for (const phase of ['quest', 'questResult', 'nominate', 'lady', 'assassin'] as const) {
    rerender({ phase, isAudioPlaying: false });
    expect(result.current.isBgmPlaying).toBe(true);
  }
  expect(audio.stopBgm).not.toHaveBeenCalled();
  expect(audio.startBgm).toHaveBeenCalledTimes(1);
});
