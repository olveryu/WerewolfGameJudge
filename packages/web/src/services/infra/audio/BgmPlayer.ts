/**
 * BgmPlayer — background music lifecycle manager.
 *
 * Responsibilities:
 * - Single-track loop mode (user-selected BGM)
 * - Playlist mode (shuffle all tracks, sequential playback, re-shuffle on cycle)
 * - pause/resume on page visibility change
 *
 * Not responsible for:
 * - Foreground game audio playback (handled by WebAudioStrategy)
 * - Deciding when to play (orchestrated by the game's BGM control)
 *
 * Boundary constraints:
 * - Volume goes through a GainNode (iOS Safari ignores HTMLAudioElement.volume)
 * - AudioContext / GainNode / MediaElementAudioSourceNode / HTMLAudioElement
 *   are all reused across tracks — in WeChat web-view, creating `new Audio()` or
 *   AudioContext outside a user gesture is silently blocked
 * - WeChat web-view (HarmonyOS ArkWeb) may swallow the `ended` event and native `loop`;
 *   `timeupdate` polling detects track end as a fallback. #trackEndFired prevents a
 *   double fire from `ended` + `timeupdate`.
 * - `isPlaying()` is the only playback truth; UI subscribes to it, never mirrors it.
 */

import { shuffleArray } from '@game-judge/game-engine/platform/random';

import { BGM_TRACKS, BGM_VOLUME, playbackSource } from '@/features/product/model/BgmCatalog';
import { playbackUrl, prepareAudio } from '@/platform/assets/preload';
import type { BgmObserver, BgmSignal } from '@/platform/diagnostics/roomEvents';
import { isCaughtError } from '@/utils/caughtError';
import { handleError } from '@/utils/errorPipeline';
import { audioLog } from '@/utils/logger';

import { ensureAudioContextRunning, getAudioContext } from './AudioContextOwner';
import { getUnlockedBgmElement } from './webAudioUnlock';

/** Brief silence between playlist tracks so the listener notices the transition. */
const PLAYLIST_GAP_MS = 2000;
const PROGRESS_CHECK_MS = 5000;

/** Use the playback codec for speculation too, without requesting both encodings. */
function prepareTracks(urls: readonly string[]): () => void {
  const probe = getUnlockedBgmElement() ?? document.createElement('audio');
  return prepareAudio(
    urls.map((url) => playbackSource(probe, url)),
    'music',
    'later',
  ).release;
}

function playbackFailureMessage(error: unknown, mediaError: MediaError | null): string {
  if (isCaughtError(error) && error.name === 'NotAllowedError')
    return '浏览器阻止了播放，请点音乐按钮重试。';
  if (mediaError?.code === 2 || (isCaughtError(error) && error.name === 'NetworkError'))
    return '背景音乐加载中断，请检查网络后重试。';
  if (
    mediaError?.code === 3 ||
    mediaError?.code === 4 ||
    (isCaughtError(error) && error.name === 'NotSupportedError')
  )
    return '无法读取或解码这首音乐，请尝试支持 AAC 或 MP3 的浏览器。';
  return '背景音乐播放失败，请重试。';
}

interface MusicPlan {
  readonly requested: readonly string[];
  readonly order: string[];
  release: () => void;
}

/** BGM player over one reused HTMLAudioElement routed through the shared AudioContext. */
export class BgmPlayer {
  #isPlaying = false;
  #active = false;
  #plan: MusicPlan | undefined;
  #playingPlan: MusicPlan | undefined;
  #nextCycle: string[] | undefined;
  #objectUrl: string | undefined;
  readonly #listeners = new Set<() => void>();
  #playlist: string[] = [];
  #currentIndex = 0;
  #isPlaylist = false;
  #volume = BGM_VOLUME;
  #observe: BgmObserver | undefined;
  #stopMonitoring: (() => void) | undefined;

  #report(bgmStage: BgmSignal['bgmStage'], audio = this.#element): void {
    if (!this.#observe) return;
    const url = this.#playlist[this.#currentIndex];
    this.#observe({
      bgmStage,
      bgmTrack: BGM_TRACKS.find((track) => track.url === url)?.id,
      audioContextState: this.#routing?.context.state ?? 'unavailable',
      volumePercent: Math.round(this.#volume * 100),
      visible: !document.hidden,
      ...(audio && {
        positionMs: Math.round(audio.currentTime * 1000),
        mediaReadyState: audio.readyState,
        mediaPaused: audio.paused,
        ...(Number.isFinite(audio.duration) && {
          trackDurationMs: Math.round(audio.duration * 1000),
        }),
      }),
    });
  }

  // Sample independently of timeupdate: a frozen element may never emit another event.
  #monitor(audio: HTMLAudioElement): void {
    this.#stopMonitoring?.();
    const context = this.#routing?.context;
    if (!this.#observe || !context) return;
    let position = audio.currentTime;
    let stalled = false;
    let progressed = false;
    const changed = () => this.#report('context');
    context.addEventListener('statechange', changed);
    const timer = setInterval(() => {
      if (document.hidden) return;
      const moving = audio.currentTime !== position && !audio.paused && context.state === 'running';
      position = audio.currentTime;
      if (!moving && !stalled) this.#report('stalled');
      if (moving && (stalled || !progressed)) this.#report(stalled ? 'recovered' : 'progress');
      stalled = !moving;
      progressed ||= moving;
    }, PROGRESS_CHECK_MS);
    this.#stopMonitoring = () => {
      clearInterval(timer);
      context.removeEventListener('statechange', changed);
      this.#stopMonitoring = undefined;
    };
  }
  #gapTimer: ReturnType<typeof setTimeout> | null = null;

  #element: HTMLAudioElement | null = null;
  #routing: { readonly context: AudioContext; readonly gain: GainNode } | null = null;
  // Held so the permanent element↔source binding is not garbage-collected.
  // eslint-disable-next-line no-unused-private-class-members
  #sourceNode: MediaElementAudioSourceNode | null = null;
  #endedHandler: (() => void) | null = null;
  #timeupdateHandler: (() => void) | null = null;
  #trackEndFired = false;
  /** Invalidates play() rejections after another attempt, pause, or release. */
  #playGeneration = 0;

  /** Whether music is playing (or between playlist tracks); `useSyncExternalStore` snapshot. */
  readonly isPlaying = (): boolean => this.#isPlaying;

  /** Pending play also owns the element, but is not audible playback. */
  isActive(): boolean {
    return this.#active;
  }

  /** Shuffle once, before play, and bound the speculative window to two encoded tracks. */
  prepare(urls: readonly string[]): () => void {
    const order = urls.length > 1 ? shuffleArray([...urls]) : [...urls];
    const plan = { requested: urls, order, release: prepareTracks(order.slice(0, 2)) };
    this.#plan = plan;
    return () => {
      if (this.#plan === plan) this.#plan = undefined;
      if (this.#playingPlan === plan) this.#playingPlan = undefined;
      plan.release();
    };
  }

  /** Notifies on every `isPlaying()` change. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Update BGM volume (0.0–1.0). Applies immediately to current playback. */
  setVolume(volume: number): void {
    this.#volume = Math.max(0, Math.min(1, volume));
    if (this.#routing) {
      this.#routing.gain.gain.value = this.#volume;
    }
  }

  /**
   * Start BGM playback; a no-op while already playing.
   * @param urls - One URL = loop mode; several = playlist (shuffle + sequential).
   */
  start(urls: readonly string[], observe?: BgmObserver): void {
    if (this.#active) {
      audioLog.debug('BGM already playing, skipping');
      return;
    }
    if (urls.length === 0) {
      throw new Error('[FAIL-FAST] BGM start called without tracks');
    }

    this.#observe = observe;
    this.#isPlaylist = urls.length > 1;
    const plan = this.#plan;
    this.#playingPlan =
      plan &&
      plan.requested.length === urls.length &&
      plan.requested.every((url, index) => url === urls[index])
        ? plan
        : undefined;
    this.#playlist =
      this.#playingPlan?.order ?? (this.#isPlaylist ? shuffleArray([...urls]) : [...urls]);
    this.#currentIndex = 0;
    this.#active = true;

    audioLog.debug('Starting BGM', {
      mode: this.#isPlaylist ? 'playlist' : 'loop',
      count: urls.length,
    });
    this.#playCurrentTrack();
  }

  /** Stops playback; the shared context and the element↔source binding stay alive for reuse. */
  stop(): void {
    if (this.#active && !this.#gapTimer) this.#report('stopped');
    this.#stopMonitoring?.();
    this.#observe = undefined;
    this.#active = false;
    this.#nextCycle = undefined;
    const plan = this.#playingPlan;
    this.#playingPlan = undefined;
    if (plan && (this.#currentIndex > 0 || this.#playlist !== plan.order)) {
      plan.release();
      plan.release = prepareTracks(plan.order.slice(0, 2));
    }
    this.#currentIndex = 0;
    this.#setPlaying(false);
    if (this.#gapTimer) {
      clearTimeout(this.#gapTimer);
      this.#gapTimer = null;
    }
    this.#releaseTrack();
    audioLog.debug('BGM stopped');
  }

  /** Pauses the current track (page hidden). */
  pause(): void {
    this.#stopMonitoring?.();
    this.#playGeneration += 1;
    this.#element?.pause();
    if (!this.#gapTimer) this.#report('paused');
  }

  /** Resumes the current track (page visible again) if BGM is playing. */
  resume(): void {
    if (!this.#active || !this.#element || this.#gapTimer) return;
    // Ensure shared context is running (covers WebKit suspended + interrupted).
    void ensureAudioContextRunning();
    this.#play(this.#element, 'resume');
    audioLog.debug('resumed web BGM');
  }

  #play(audio: HTMLAudioElement, attempt: string): void {
    this.#report('requested', audio);
    this.#monitor(audio);
    const generation = ++this.#playGeneration;
    const trackIndex = this.#currentIndex;
    const track = audio.src;
    audio.play().then(
      () => {
        if (generation !== this.#playGeneration) return;
        this.#report('started', audio);
        this.#setPlaying(true);
        audioLog.debug('BGM playback started', { trackIndex });
      },
      (error: unknown) => {
        const details = {
          attempt,
          trackIndex,
          track,
          visibility: document.visibilityState,
          audioContextState: this.#routing?.context.state ?? 'unavailable',
          mediaErrorCode: audio.error?.code,
          mediaErrorMessage: audio.error?.message,
        };
        if (generation !== this.#playGeneration) {
          if (isCaughtError(error) && error.name === 'AbortError') {
            audioLog.info('BGM play request interrupted by a newer operation', details, error);
          } else {
            audioLog.warn('Superseded BGM play request failed', details, error);
          }
          return;
        }
        audioLog.warn('BGM play request failed; stopping', details, error);
        this.#report('failed', audio);
        const alertMessage = playbackFailureMessage(error, audio.error);
        this.stop();
        handleError(error, {
          label: '背景音乐播放',
          logger: audioLog,
          feedback: 'toast',
          alertMessage,
          isExpected: (failure) => isCaughtError(failure) && failure.name === 'NotAllowedError',
        });
      },
    );
  }

  #setPlaying(isPlaying: boolean): void {
    if (this.#isPlaying === isPlaying) return;
    this.#isPlaying = isPlaying;
    for (const listener of this.#listeners) listener();
  }

  #playCurrentTrack(): void {
    if (!this.#active) return;

    const url = this.#playlist[this.#currentIndex];
    if (url === undefined) {
      throw new Error(`[FAIL-FAST] BGM playlist has no track at ${this.#currentIndex}`);
    }
    try {
      this.#playTrack(url, !this.#isPlaylist);
    } catch (error) {
      this.#report('failed');
      this.stop();
      throw error;
    }
  }

  /**
   * The GainNode routing on the shared AudioContext, created once. The context MUST exist by
   * the time BGM plays (the user already tapped in the room); null means the unlock never
   * fired, and creating an unauthorized context here would only play silently.
   */
  #acquireRouting(): { readonly context: AudioContext; readonly gain: GainNode } | null {
    if (this.#routing && this.#routing.context.state !== 'closed') return this.#routing;
    const context = getAudioContext();
    if (!context || context.state === 'closed') return null;
    const gain = context.createGain();
    gain.connect(context.destination);
    this.#routing = { context, gain };
    return this.#routing;
  }

  #playTrack(url: string, loop: boolean): void {
    const routing = this.#acquireRouting();
    if (!routing) {
      this.#report('failed');
      audioLog.error(
        'BgmPlayer: no shared AudioContext available — webAudioUnlock may not have fired',
      );
      this.stop();
      return;
    }

    // Fire-and-forget is safe because ensureAudioContextRunning never rejects.
    void ensureAudioContextRunning();
    routing.gain.gain.value = this.#volume;

    // Android WebView needs the gesture-authorized element, including for format selection.
    const audio = this.#element ?? getUnlockedBgmElement() ?? new Audio();
    const sourceUrl = playbackUrl(playbackSource(audio, url));
    if (this.#objectUrl) URL.revokeObjectURL(this.#objectUrl);
    this.#objectUrl = sourceUrl.startsWith('blob:') ? sourceUrl : undefined;
    audio.src = sourceUrl;
    if (!this.#element) {
      // createMediaElementSource binds an element permanently; a second call throws.
      const source = routing.context.createMediaElementSource(audio);
      source.connect(routing.gain);
      this.#element = audio;
      this.#sourceNode = source;
    }
    audio.loop = loop;
    this.#trackEndFired = false;
    this.#removeTrackListeners(audio);

    if (!loop) {
      this.#endedHandler = () => this.#handleTrackEnd();
      audio.addEventListener('ended', this.#endedHandler);
    }
    this.#timeupdateHandler = () => this.#detectTrackEnd(loop);
    audio.addEventListener('timeupdate', this.#timeupdateHandler);

    this.#play(audio, 'track');
    const plan = this.#playingPlan;
    if (!loop && plan && (this.#currentIndex > 0 || this.#playlist !== plan.order)) {
      const next = this.#playlist[this.#currentIndex + 1];
      if (!next) this.#nextCycle = shuffleArray([...this.#playlist]);
      const following = next ?? this.#nextCycle?.[0];
      if (!following) throw new Error('[FAIL-FAST] Empty BGM playlist cycle');
      const release = prepareTracks([url, following]);
      plan.release();
      plan.release = release;
    }
  }

  /** WeChat ArkWeb fallback: may not fire `ended` and may ignore `audio.loop`. */
  #detectTrackEnd(loop: boolean): void {
    const element = this.#element;
    if (!element || !Number.isFinite(element.duration) || element.duration === 0) return;
    if (element.currentTime < element.duration - 0.5) {
      // The loop wrapped back to the start: the next end may fire again.
      if (loop) this.#trackEndFired = false;
      return;
    }
    if (this.#trackEndFired) return;

    if (!loop) {
      this.#handleTrackEnd();
      return;
    }
    this.#trackEndFired = true;
    audioLog.debug('timeupdate loop fallback triggered');
    element.currentTime = 0;
    this.#play(element, 'loop fallback');
  }

  #handleTrackEnd(): void {
    if (this.#trackEndFired) return;
    this.#trackEndFired = true;
    if (!this.#active) return;
    this.#stopMonitoring?.();

    this.#playGeneration += 1;
    this.#element?.pause();
    this.#currentIndex++;
    if (this.#currentIndex >= this.#playlist.length) {
      this.#playlist = this.#nextCycle ?? shuffleArray(this.#playlist);
      this.#nextCycle = undefined;
      this.#currentIndex = 0;
      audioLog.debug('BGM playlist cycle complete, re-shuffled');
    }

    this.#gapTimer = setTimeout(() => {
      this.#gapTimer = null;
      this.#playCurrentTrack();
    }, PLAYLIST_GAP_MS);
  }

  #removeTrackListeners(audio: HTMLAudioElement): void {
    if (this.#endedHandler) {
      audio.removeEventListener('ended', this.#endedHandler);
      this.#endedHandler = null;
    }
    if (this.#timeupdateHandler) {
      audio.removeEventListener('timeupdate', this.#timeupdateHandler);
      this.#timeupdateHandler = null;
    }
  }

  /**
   * Pause, clear src and remove listeners. The element, its source node, the GainNode and
   * the shared AudioContext stay alive: the context is owned by AudioContextOwner, and the
   * element↔source binding is permanent (re-binding throws InvalidStateError).
   */
  #releaseTrack(): void {
    if (this.#objectUrl) URL.revokeObjectURL(this.#objectUrl);
    this.#objectUrl = undefined;
    const audio = this.#element;
    if (!audio) return;
    this.#playGeneration += 1;
    this.#removeTrackListeners(audio);
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
}
