import './SettingsPage.css';
import './MusicSettingsPage.css';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation, useParams } from 'react-router';

import gramophone from '@/assets/journal/gram.svg';
import score from '@/assets/journal/score.svg';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import { Radio } from '@/components/Radio';
import { ScreenHeader } from '@/components/ScreenHeader';
import { PlacedHeading } from '@/components/SectionHeading';
import { Switch } from '@/components/Switch';
import { useServices } from '@/contexts/ServiceContext';
import {
  BGM_TRACKS,
  type BgmTrackEntry,
  type BgmTrackSetting,
  playbackSource,
  resolveBgmTrackUrls,
} from '@/features/product/model/BgmCatalog';
import { roomPath } from '@/features/room/navigation/roomFlowNavigation';
import { reportAudioPreviewFailure } from '@/features/settings/audioPreviewFailure';
import { audioSettings } from '@/features/settings/audioSettings';
import { isExpectedStorageError } from '@/features/settings/services/userSettingsStorage';
import { type ClientGameAudioPreview, loadClientGameAudioPreviews } from '@/games/catalog';
import { prepareAudio } from '@/platform/assets/preload';
import type { AudioPreviewPlayback, AudioService } from '@/services/infra/AudioService';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { createLogger } from '@/utils/logger';

const musicSettingsLog = createLogger('MusicSettings');
const VOLUME_STEPS = 100;

function reportSaveFailure(error: unknown): void {
  handleError(error, {
    label: '保存音乐设置',
    logger: musicSettingsLog,
    alertMessage: '设置未保存，请检查浏览器存储权限后重试',
    isExpected: isExpectedStorageError,
  });
}

/** Runs a synchronous settings write; a failed write leaves the store unchanged and is reported. */
function saveSetting(write: () => void): boolean {
  try {
    write();
    return true;
  } catch (error: unknown) {
    reportSaveFailure(error);
    return false;
  }
}

function EqualizerBars() {
  return (
    <span className="music-equalizer" aria-hidden>
      <span />
      <span />
      <span />
    </span>
  );
}

function VolumeSlider({
  label,
  value,
  onValueChange,
  onCommit,
}: {
  readonly label: string;
  readonly value: number;
  readonly onValueChange: (value: number) => void;
  readonly onCommit: () => void;
}) {
  const percent = Math.round(value * VOLUME_STEPS);
  return (
    <div className="music-volume">
      <span className="music-volume-label">音量</span>
      <span className="music-volume-row">
        <InkIcon name="voice" />
        {/* eslint-disable-next-line react/forbid-elements -- native range slider primitive */}
        <input
          type="range"
          className="music-volume-input"
          min={0}
          max={VOLUME_STEPS}
          step={1}
          value={percent}
          aria-label={label}
          aria-valuetext={`${percent}%`}
          onChange={(event) => onValueChange(Number(event.target.value) / VOLUME_STEPS)}
          onPointerUp={onCommit}
          onKeyUp={onCommit}
          onBlur={onCommit}
        />
        <span className="music-volume-value" aria-hidden>
          {percent}%
        </span>
      </span>
    </div>
  );
}

function TrackRow({
  track,
  isSelected,
  isPreviewing,
  onSelect,
  onPreviewToggle,
}: {
  readonly track: BgmTrackEntry;
  readonly isSelected: boolean;
  readonly isPreviewing: boolean;
  readonly onSelect: () => void;
  readonly onPreviewToggle: () => void;
}) {
  return (
    <div className="music-track" data-selected={isSelected || undefined}>
      <label
        className="music-track-select"
        data-press
        data-testid={TESTIDS.musicBgmTrack(track.id)}
      >
        <span className="visually-hidden">
          <Radio name="bgm-track" checked={isSelected} onChange={onSelect} />
        </span>
        <span className="music-track-number" aria-hidden>
          {isSelected && <InkIcon name="check" />}
        </span>
        <span className="music-track-info">
          <span className="music-track-label">{track.label}</span>
          <span className="music-track-meta">
            <span className="music-track-subtitle">{track.subtitle}</span>
            <span className="music-track-mood">{track.mood}</span>
          </span>
        </span>
      </label>
      {isPreviewing && <EqualizerBars />}
      <IconButton
        size="lg"
        variant="plain"
        active={isPreviewing}
        label={isPreviewing ? `停止试听 ${track.label}` : `试听 ${track.label}`}
        icon={
          <span className="music-audition">
            <InkIcon name={isPreviewing ? 'stop' : 'play'} />
            <span>{isPreviewing ? '停止' : '试听'}</span>
          </span>
        }
        onClick={onPreviewToggle}
      />
    </div>
  );
}

function BgmSection({
  audioService,
  preview,
}: {
  readonly audioService: AudioService;
  readonly preview: AudioPreviewPlayback;
}) {
  const settings = useSyncExternalStore(audioSettings.subscribe, audioSettings.getSnapshot);
  const isBgmPlaying = useSyncExternalStore(preview.subscribeBgm, preview.isBgmPlaying);
  const [requestedPreview, setRequestedPreview] = useState<BgmTrackEntry | null>(null);
  // The player owns playback truth: a preview it stopped (play() rejected) shows as stopped.
  const previewingTrack = isBgmPlaying ? requestedPreview : null;
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const previewActiveRef = useRef(false);

  useEffect(() => {
    if (!settings.bgmEnabled) return;
    const probe = document.createElement('audio');
    const candidates = resolveBgmTrackUrls(settings.bgmTrack).slice(0, 2);
    return prepareAudio(
      candidates.map((url) => playbackSource(probe, url)),
      'music preview',
      'later',
    ).release;
  }, [settings.bgmEnabled, settings.bgmTrack]);

  useEffect(
    () => () => {
      if (previewActiveRef.current) preview.stopBgm();
    },
    [preview],
  );

  const stopPreview = () => {
    preview.stopBgm();
    previewActiveRef.current = false;
    setRequestedPreview(null);
  };

  const toggleBgm = (enabled: boolean) => {
    saveSetting(() => audioSettings.setBgmEnabled(enabled));
    if (!enabled && previewActiveRef.current) stopPreview();
  };

  // Selection never starts or stops a preview: the two are independent.
  const selectTrack = (track: BgmTrackSetting) => {
    saveSetting(() => audioSettings.setBgmTrack(track));
  };

  const togglePreview = (track: BgmTrackEntry) => {
    if (previewingTrack?.id === track.id) {
      stopPreview();
      return;
    }
    preview.stopBgm();
    try {
      preview.startBgm([track.url]);
      previewActiveRef.current = true;
      setRequestedPreview(track);
    } catch (error) {
      reportAudioPreviewFailure(error, '试听背景音乐');
    }
  };

  const changeVolume = (value: number) => {
    setVolumeDraft(value);
    audioService.setBgmVolume(value);
  };

  const commitVolume = () => {
    if (volumeDraft === null) return;
    setVolumeDraft(null);
    if (!saveSetting(() => audioSettings.setBgmVolume(volumeDraft))) {
      audioService.setBgmVolume(audioSettings.getSnapshot().bgmVolume);
    }
  };

  const disabled = !settings.bgmEnabled;
  return (
    <section className="settings-card">
      <div className="music-card-header ink-scene">
        <InkWash src={score} className="ink-landscape" />
        <InkWash src={gramophone} className="music-gramophone" />
        <PlacedHeading className="music-heading">背景音乐</PlacedHeading>
        <Switch
          variant="seal"
          checked={settings.bgmEnabled}
          aria-label="背景音乐"
          data-testid={TESTIDS.musicBgmSwitch}
          onChange={(event) => toggleBgm(event.target.checked)}
        />
        <div className="music-mode">
          <label
            className="music-random"
            data-press
            data-selected={settings.bgmTrack === 'random' || undefined}
          >
            <Radio
              name="bgm-track"
              disabled={disabled}
              checked={settings.bgmTrack === 'random'}
              onChange={() => selectTrack('random')}
            />
            <InkIcon name="swap" />
            <span>随机播放</span>
          </label>
          <span className="music-mode-summary">
            {settings.bgmTrack === 'random' ? '已选随机' : '已选单曲'} · 共 {BGM_TRACKS.length} 首
          </span>
        </div>
      </div>
      <div className="music-bgm-body">
        <fieldset className="music-track-fieldset" disabled={disabled} aria-label="曲目">
          <div className="music-track-list">
            {BGM_TRACKS.map((track) => (
              <TrackRow
                key={track.id}
                track={track}
                isSelected={settings.bgmTrack === track.id}
                isPreviewing={previewingTrack?.id === track.id}
                onSelect={() => selectTrack(track.id)}
                onPreviewToggle={() => togglePreview(track)}
              />
            ))}
          </div>
        </fieldset>
        <VolumeSlider
          label="背景音乐音量"
          value={volumeDraft ?? settings.bgmVolume}
          onValueChange={changeVolume}
          onCommit={commitVolume}
        />
      </div>
    </section>
  );
}

function GameAudioSection({
  audioService,
  previews,
}: {
  readonly audioService: AudioService;
  readonly previews: readonly ClientGameAudioPreview[];
}) {
  const settings = useSyncExternalStore(audioSettings.subscribe, audioSettings.getSnapshot);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const [previewingGameType, setPreviewingGameType] = useState<
    ClientGameAudioPreview['gameType'] | null
  >(null);
  // A fresh object per invocation, so a stopped invocation's completion cannot clear a restart.
  const activePlaybackRef = useRef<{ readonly preview: ClientGameAudioPreview } | null>(null);
  useEffect(
    () =>
      prepareAudio(
        previews.map((preview) => preview.url),
        'voice preview',
        'current',
      ).release,
    [previews],
  );

  useEffect(
    () => () => {
      activePlaybackRef.current?.preview.stop();
      activePlaybackRef.current = null;
    },
    [],
  );

  const changeVolume = (value: number) => {
    setVolumeDraft(value);
    audioService.setGameAudioVolume(value);
  };

  const commitVolume = () => {
    if (volumeDraft === null) return;
    setVolumeDraft(null);
    if (!saveSetting(() => audioSettings.setGameAudioVolume(volumeDraft))) {
      audioService.setGameAudioVolume(audioSettings.getSnapshot().gameAudioVolume);
    }
  };

  const togglePreview = (preview: ClientGameAudioPreview) => {
    const activePlayback = activePlaybackRef.current;
    if (activePlayback?.preview.gameType === preview.gameType) {
      activePlayback.preview.stop();
      activePlaybackRef.current = null;
      setPreviewingGameType(null);
      return;
    }
    activePlayback?.preview.stop();
    const playback = { preview };
    activePlaybackRef.current = playback;
    setPreviewingGameType(preview.gameType);
    void preview
      .play()
      .catch((error: unknown) => {
        if (activePlaybackRef.current !== playback) return;
        reportAudioPreviewFailure(error, '试听游戏音效');
      })
      .finally(() => {
        if (activePlaybackRef.current !== playback) return;
        activePlaybackRef.current = null;
        setPreviewingGameType(null);
      });
  };

  return (
    <section className="settings-card">
      <PlacedHeading className="settings-card-title">
        <InkIcon name="voice" className="music-title-icon" /> 游戏音效
      </PlacedHeading>
      <VolumeSlider
        label="游戏音效音量"
        value={volumeDraft ?? settings.gameAudioVolume}
        onValueChange={changeVolume}
        onCommit={commitVolume}
      />
      <div className="music-preview-row">
        {previews.map((preview) => {
          const isPreviewing = previewingGameType === preview.gameType;
          return (
            <Button
              key={preview.gameType}
              variant="secondary"
              size="sm"
              onClick={() => togglePreview(preview)}
            >
              <InkIcon name={isPreviewing ? 'stop' : 'play'} />
              <span>{isPreviewing ? '停止试听' : preview.label}</span>
            </Button>
          );
        })}
      </div>
    </section>
  );
}

/**
 * Music settings: background-music switch, track selection and preview, and the BGM and
 * game-audio volumes. Opened from a room (`/settings/music/:roomCode`), Back returns to that room.
 */
export function MusicSettingsContent() {
  const { loadAudioService } = useServices();
  const audio = useQuery({
    queryKey: ['musicSettingsAudio'],
    queryFn: async () => {
      const audioService = await loadAudioService();
      const preview = audioService.createPreviewPlayback();
      return { audioService, preview, previews: await loadClientGameAudioPreviews(preview) };
    },
    staleTime: Infinity,
  });
  const location = useLocation();
  if (audio.isPending)
    return (
      <p role="status" className="settings-content">
        正在加载音频
      </p>
    );
  if (audio.isError) {
    // The audio service load is cached for the page's lifetime (`cacheLoad`) and the rest of the
    // load is synchronous, so running it again fails the same way; the way out is a reload.
    const reload = () => {
      musicSettingsLog.info(
        'reloading the page after the audio failed to load',
        { path: location.pathname },
        audio.error,
      );
      window.location.reload();
    };
    return (
      <div className="settings-content">
        <p role="alert">音频加载失败</p>
        <Button onClick={reload}>重新加载</Button>
      </div>
    );
  }
  return (
    <div className="settings-content settings-sheet music-sheet">
      <BgmSection audioService={audio.data.audioService} preview={audio.data.preview} />
      <GameAudioSection audioService={audio.data.audioService} previews={audio.data.previews} />
    </div>
  );
}

/** Music settings standalone page, also available while inside a room. */
export function MusicSettingsPage() {
  const { roomCode } = useParams();
  return (
    <div className="settings-page">
      <ScreenHeader
        title="音乐设置"
        parentPath={roomCode === undefined ? '/' : roomPath(roomCode)}
        backTestId={TESTIDS.musicSettingsBack}
      />
      <main>
        <MusicSettingsContent />
      </main>
    </div>
  );
}
