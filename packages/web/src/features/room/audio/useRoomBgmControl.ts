/**
 * useRoomBgmControl — the single host background-music lifecycle for every room with BGM.
 *
 * The AudioService is an app-wide singleton, so music outlives a room unless the room stops it.
 * Each game supplies one BGM lifecycle mapping that it passes both here and to
 * `useRoomAudioOrchestration`:
 * - a transition into 'auto' starts the music when it is enabled in the audio settings;
 * - a host mounting while already 'auto' waits for the room's resume gesture (`onResumed`), which
 *   the shared orchestration requires there: browsers start audio only from a user gesture;
 * - a transition into 'manual' or 'off' stops the music, and a mount outside 'auto' stops leftovers;
 * - unmounting the room or losing host ownership stops the music.
 */

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { resolveBgmTrackUrls } from '@/features/product/model/BgmCatalog';
import { audioSettings } from '@/features/settings/audioSettings';
import {
  type BgmObserver,
  recordRoomEvent,
  type RoomContext,
} from '@/platform/diagnostics/roomEvents';
import type { Logger } from '@/utils/logger';

/** Music and volume operations supplied by a game's AudioService adapter. */
export interface RoomBgmPlaybackPort {
  readonly prepareBgm: (urls: readonly string[]) => () => void;
  readonly clearPreloaded: () => void;
  readonly startBgm: (urls: readonly string[], observe: BgmObserver) => void;
  readonly stopBgm: () => void;
  readonly isBgmPlaying: () => boolean;
  readonly subscribeBgm: (listener: () => void) => () => void;
  readonly setBgmVolume: (volume: number) => void;
  readonly setGameAudioVolume: (volume: number) => void;
}

/**
 * - auto: the music follows the game;
 * - manual: only the host's explicit play/stop choice;
 * - off: no music.
 */
export type RoomBgmLifecycle = 'auto' | 'manual' | 'off';

export interface RoomBgmControlState {
  readonly isBgmPlaying: boolean;
  readonly playBgm: () => void;
  readonly stopBgm: () => void;
  readonly startBgmIfEnabled: () => void;
}

interface RoomBgmControlOptions {
  readonly audio: RoomBgmPlaybackPort;
  readonly isHost: boolean;
  readonly lifecycle: RoomBgmLifecycle;
  readonly room: RoomContext;
  /** The game's audio logger, shared with its narration logs. */
  readonly logger: Pick<Logger, 'info'>;
}

export function useRoomBgmControl({
  audio,
  isHost,
  lifecycle,
  room: { roomCode, roomId, gameType },
  logger,
}: RoomBgmControlOptions): RoomBgmControlState {
  const isBgmPlaying = useSyncExternalStore(audio.subscribeBgm, audio.isBgmPlaying);
  const { bgmEnabled, bgmTrack } = useSyncExternalStore(
    audioSettings.subscribe,
    audioSettings.getSnapshot,
  );
  useEffect(() => {
    if (!isHost || !bgmEnabled) return;
    return audio.prepareBgm(resolveBgmTrackUrls(bgmTrack));
  }, [audio, isHost, roomCode, bgmEnabled, bgmTrack]);
  const playBgm = useCallback(() => {
    const settings = audioSettings.getSnapshot();
    audio.setBgmVolume(settings.bgmVolume);
    audio.startBgm(resolveBgmTrackUrls(settings.bgmTrack), (signal) =>
      recordRoomEvent({ roomCode, roomId, gameType }, { type: 'room.bgm.playback', signal }),
    );
  }, [audio, roomCode, roomId, gameType]);
  const startBgmIfEnabled = useCallback(() => {
    if (audioSettings.getSnapshot().bgmEnabled) playBgm();
  }, [playBgm]);

  useEffect(() => {
    if (isHost) audio.setGameAudioVolume(audioSettings.getSnapshot().gameAudioVolume);
  }, [audio, isHost]);

  // Only a lifecycle change acts, so an explicit play inside an unchanged lifecycle is kept.
  const previousLifecycleRef = useRef<RoomBgmLifecycle | null>(null);
  useEffect(() => {
    const previous = previousLifecycleRef.current;
    previousLifecycleRef.current = lifecycle;
    if (!isHost || previous === lifecycle) return;
    const from = previous ?? 'mount';
    const wasPlaying = audio.isBgmPlaying();
    if (lifecycle !== 'auto') {
      logger.info('Room BGM lifecycle changed', {
        roomCode,
        from,
        to: lifecycle,
        action: 'stop',
        wasPlaying,
      });
      audio.stopBgm();
      return;
    }
    if (previous === null) {
      logger.info('Room BGM lifecycle changed', {
        roomCode,
        from,
        to: lifecycle,
        action: 'await-resume',
        wasPlaying,
      });
      return;
    }
    const enabled = audioSettings.getSnapshot().bgmEnabled;
    logger.info('Room BGM lifecycle changed', {
      roomCode,
      from,
      to: lifecycle,
      action: enabled ? 'start' : 'skip-disabled',
      wasPlaying,
    });
    if (enabled) playBgm();
  }, [audio, isHost, lifecycle, logger, playBgm, roomCode]);

  useEffect(() => {
    if (!isHost) return;
    return () => {
      logger.info('Room BGM released on host exit', {
        roomCode,
        wasPlaying: audio.isBgmPlaying(),
      });
      audio.stopBgm();
      audio.clearPreloaded();
    };
  }, [audio, isHost, logger, roomCode]);

  return { isBgmPlaying, playBgm, stopBgm: audio.stopBgm, startBgmIfEnabled };
}
