/** The shared host BGM lifecycle: transitions start or stop music, mounts and exits never leak it. */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BGM_TRACKS } from '@/features/product/model/BgmCatalog';
import { audioSettings } from '@/features/settings/audioSettings';
import { createFakeBgm } from '@/test-utils/fakeBgm';

import { type RoomBgmLifecycle, useRoomBgmControl } from '../useRoomBgmControl';

function createAudio() {
  return { ...createFakeBgm(), setBgmVolume: vi.fn(), setGameAudioVolume: vi.fn() };
}

let audio = createAudio();
let logger = { info: vi.fn() };

interface MusicProps {
  readonly isHost: boolean;
  readonly lifecycle: RoomBgmLifecycle;
}

function renderMusic(initialProps: MusicProps) {
  return renderHook(
    ({ isHost, lifecycle }: MusicProps) =>
      useRoomBgmControl({
        audio,
        isHost,
        lifecycle,
        room: { roomCode: '1234', roomId: 'a'.repeat(64), gameType: 'werewolf' },
        logger,
      }),
    { initialProps },
  );
}

beforeEach(() => {
  audio = createAudio();
  logger = { info: vi.fn() };
  audioSettings.setBgmEnabled(true);
  audioSettings.setBgmTrack('random');
  audioSettings.setBgmVolume(0.3);
  audioSettings.setGameAudioVolume(0.8);
});

afterEach(() => {
  localStorage.clear();
});

it('only the host prepares the configured playlist before auto and releases on handover', () => {
  const release = vi.fn<() => void>();
  audio.prepareBgm.mockReturnValue(release);
  const { rerender } = renderMusic({ isHost: false, lifecycle: 'off' });
  expect(audio.prepareBgm).not.toHaveBeenCalled();
  rerender({ isHost: true, lifecycle: 'off' });
  expect(audio.prepareBgm).toHaveBeenCalledWith(BGM_TRACKS.map(({ url }) => url));
  expect(audio.startBgm).not.toHaveBeenCalled();
  rerender({ isHost: false, lifecycle: 'off' });
  expect(release).toHaveBeenCalledOnce();
  expect(audio.clearPreloaded).toHaveBeenCalledOnce();
});

describe('lifecycle transitions', () => {
  it('waits for the resume gesture when the host mounts already in auto', () => {
    const { result } = renderMusic({ isHost: true, lifecycle: 'auto' });
    expect(audio.startBgm).not.toHaveBeenCalled();
    expect(result.current.isBgmPlaying).toBe(false);
    act(() => result.current.startBgmIfEnabled());
    expect(result.current.isBgmPlaying).toBe(true);
  });

  it('starts on a transition into auto with the saved volume', () => {
    const { result, rerender } = renderMusic({ isHost: true, lifecycle: 'off' });
    expect(audio.startBgm).not.toHaveBeenCalled();
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(true);
    expect(audio.startBgm).toHaveBeenCalledWith(
      BGM_TRACKS.map((entry) => entry.url),
      expect.any(Function),
    );
    expect(audio.setBgmVolume).toHaveBeenCalledWith(0.3);
  });

  it('honors disabled auto-play and still permits an explicit play with the saved track', () => {
    audioSettings.setBgmEnabled(false);
    const firstTrack = BGM_TRACKS[0];
    if (firstTrack === undefined) throw new Error('BGM catalog is empty');
    audioSettings.setBgmTrack(firstTrack.id);
    const { result, rerender } = renderMusic({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(audio.startBgm).not.toHaveBeenCalled();
    act(() => result.current.playBgm());
    expect(audio.startBgm).toHaveBeenCalledWith([firstTrack.url], expect.any(Function));
    expect(audio.setBgmVolume).toHaveBeenCalledWith(0.3);
  });

  it.each<RoomBgmLifecycle>(['off', 'manual'])('stops when auto turns %s', (next) => {
    const { result, rerender } = renderMusic({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(true);
    rerender({ isHost: true, lifecycle: next });
    expect(result.current.isBgmPlaying).toBe(false);
  });

  it.each<RoomBgmLifecycle>(['off', 'manual'])(
    'keeps an explicit play while the lifecycle stays %s',
    (lifecycle) => {
      const { result, rerender } = renderMusic({ isHost: true, lifecycle });
      act(() => result.current.playBgm());
      audio.stopBgm.mockClear();
      rerender({ isHost: true, lifecycle });
      expect(result.current.isBgmPlaying).toBe(true);
      expect(audio.stopBgm).not.toHaveBeenCalled();
    },
  );

  it('stops leftover music when the host mounts outside auto', () => {
    audio.startBgm(['leftover']);
    renderMusic({ isHost: true, lifecycle: 'off' });
    expect(audio.isBgmPlaying()).toBe(false);
  });
});

describe('ownership and exit', () => {
  it('stops music when the room unmounts', () => {
    const { result, rerender, unmount } = renderMusic({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(true);
    unmount();
    expect(audio.isBgmPlaying()).toBe(false);
  });

  it('stops music when host ownership is lost', () => {
    const { result, rerender } = renderMusic({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(true);
    rerender({ isHost: false, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(false);
  });

  it('sets narration volume only for the host', () => {
    renderMusic({ isHost: true, lifecycle: 'off' });
    expect(audio.setGameAudioVolume).toHaveBeenCalledWith(0.8);
  });

  it('does not touch shared audio for a player or spectator', () => {
    const { rerender, unmount } = renderMusic({ isHost: false, lifecycle: 'off' });
    rerender({ isHost: false, lifecycle: 'auto' });
    unmount();
    expect(audio.setGameAudioVolume).not.toHaveBeenCalled();
    expect(audio.startBgm).not.toHaveBeenCalled();
    expect(audio.stopBgm).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalled();
  });

  it('shows the player stopping on its own instead of a stale playing state', () => {
    const { result, rerender } = renderMusic({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    expect(result.current.isBgmPlaying).toBe(true);
    act(() => audio.stopOnItsOwn());
    expect(result.current.isBgmPlaying).toBe(false);
  });
});

describe('logging', () => {
  it('records every lifecycle decision with the room and the playing state', () => {
    const { rerender, unmount } = renderMusic({ isHost: true, lifecycle: 'auto' });
    rerender({ isHost: true, lifecycle: 'off' });
    rerender({ isHost: true, lifecycle: 'auto' });
    audioSettings.setBgmEnabled(false);
    rerender({ isHost: true, lifecycle: 'manual' });
    rerender({ isHost: true, lifecycle: 'auto' });
    unmount();
    expect(logger.info.mock.calls).toEqual([
      [
        'Room BGM lifecycle changed',
        { roomCode: '1234', from: 'mount', to: 'auto', action: 'await-resume', wasPlaying: false },
      ],
      [
        'Room BGM lifecycle changed',
        { roomCode: '1234', from: 'auto', to: 'off', action: 'stop', wasPlaying: false },
      ],
      [
        'Room BGM lifecycle changed',
        { roomCode: '1234', from: 'off', to: 'auto', action: 'start', wasPlaying: false },
      ],
      [
        'Room BGM lifecycle changed',
        { roomCode: '1234', from: 'auto', to: 'manual', action: 'stop', wasPlaying: true },
      ],
      [
        'Room BGM lifecycle changed',
        {
          roomCode: '1234',
          from: 'manual',
          to: 'auto',
          action: 'skip-disabled',
          wasPlaying: false,
        },
      ],
      ['Room BGM released on host exit', { roomCode: '1234', wasPlaying: false }],
    ]);
  });
});
