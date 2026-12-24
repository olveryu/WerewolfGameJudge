import type { PlaybackObserver } from '@/features/product/model/AudioClip';
import { playbackUrl, prepareAudio } from '@/platform/assets/preload';
import { audioLog } from '@/utils/logger';

import { getUnlockedAudioElement } from './webAudioUnlock';

export const WEB_AUDIO_LOAD_TIMEOUT_MS = 15000;
const LOAD_RETRY_DELAY_MS = 2000;
const NO_PROGRESS_MS = 10000;
const SAMPLE_MS = 1000;

type Stage = 'loading' | 'starting' | 'playing';

/** One clip owns all callbacks, including those from a superseded play() promise. */
class Playback {
  #stage: Stage | 'paused' | 'settled' = 'loading';
  #timer: ReturnType<typeof setTimeout> | undefined;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #attempt = 0;
  #lastProgress = 0;
  #position = 0;
  #loaded = false;
  #started = false;
  #prepared: string | undefined;

  constructor(
    private readonly audio: HTMLAudioElement,
    private readonly url: string,
    private readonly done: (error?: Error) => void,
    private readonly observe?: PlaybackObserver,
  ) {}

  /** A page hidden during loading starts a fresh bounded load when visible again. */
  load(): void {
    this.#stage = 'loading';
    this.#lastProgress = performance.now();
    const ready = () => {
      if (this.#stage !== 'loading') return;
      this.#clearTimers();
      this.#loaded = true;
      this.#start(false);
    };
    this.audio.oncanplaythrough = ready;
    this.audio.onerror = () => {
      if (this.#stage !== 'loading' || this.#retry !== undefined) return;
      this.#retry = setTimeout(() => {
        this.#retry = undefined;
        if (this.#stage === 'loading') this.#fetch(ready);
      }, LOAD_RETRY_DELAY_MS);
    };
    this.#timer = setTimeout(() => {
      this.#finish(new Error(`WEB audio load timed out after ${WEB_AUDIO_LOAD_TIMEOUT_MS}ms`));
    }, WEB_AUDIO_LOAD_TIMEOUT_MS);
    this.#fetch(ready);
  }

  #fetch(ready: () => void): void {
    try {
      // A retry after a media error must reload the original file, not the same bad blob.
      if (this.#prepared?.startsWith('blob:')) URL.revokeObjectURL(this.#prepared);
      const source = this.#prepared === undefined ? playbackUrl(this.url) : this.url;
      this.#prepared = source;
      this.audio.src = source;
      this.audio.load();
      if (this.audio.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
        ready();
      }
    } catch (error) {
      this.#finish(new Error('WEB audio load failed', { cause: error }));
    }
  }

  #start(resuming: boolean): void {
    const attempt = ++this.#attempt;
    this.#stage = 'starting';
    this.audio.oncanplaythrough = null;
    this.audio.onended = () => {
      if (attempt === this.#attempt && this.audio.ended) this.#finish();
    };
    this.audio.onerror = () => {
      if (attempt === this.#attempt) this.#finish(new Error('WEB audio playback failed'));
    };
    this.#lastProgress = performance.now();
    this.#position = this.audio.currentTime;
    this.#timer = setTimeout(this.#sample, SAMPLE_MS);
    const fail = (cause: unknown) => {
      if (attempt !== this.#attempt) return;
      this.#finish(
        new Error(resuming ? 'WEB resume play() rejected' : 'WEB play() rejected', { cause }),
      );
    };
    try {
      this.audio.play().then(() => {
        if (attempt === this.#attempt) this.#markPlaying();
      }, fail);
    } catch (error) {
      fail(error);
    }
  }

  #markPlaying(): void {
    this.#stage = 'playing';
    if (!this.#started) {
      this.#started = true;
      this.observe?.({ kind: 'playbackStarted' });
    }
  }

  // canplaythrough is an estimate. Only an advancing media clock renews the deadline.
  readonly #sample = (): void => {
    if (this.#stage !== 'starting' && this.#stage !== 'playing') return;
    const now = performance.now();
    if (this.audio.currentTime > this.#position) {
      this.#position = this.audio.currentTime;
      this.#lastProgress = now;
      this.#markPlaying();
    } else if (now - this.#lastProgress >= NO_PROGRESS_MS) {
      this.#finish(new Error(`WEB audio ${this.#stage} made no progress`), true);
      return;
    }
    this.#timer = setTimeout(this.#sample, SAMPLE_MS);
  };

  #clearTimers(): void {
    clearTimeout(this.#timer);
    clearTimeout(this.#retry);
    this.#retry = undefined;
  }

  #finish(error?: Error, stalled = false): void {
    const stage = this.#stage;
    if (stage === 'settled') return;
    this.#stage = 'settled';
    ++this.#attempt;
    this.#clearTimers();
    this.audio.onended = null;
    this.audio.onerror = null;
    this.audio.oncanplaythrough = null;
    if (error && error.name !== 'AbortError' && stage !== 'paused') {
      this.observe?.({
        kind: stalled ? 'stalled' : 'failed',
        stage,
        durationMs: Math.round(performance.now() - this.#lastProgress),
        positionMs: Math.round(this.audio.currentTime * 1000),
        readyState: this.audio.readyState,
        paused: this.audio.paused,
      });
    }
    if (this.#prepared?.startsWith('blob:')) URL.revokeObjectURL(this.#prepared);
    this.done(error);
  }

  /** Cancel without treating a partial clip as completed. */
  cancel(): void {
    this.#finish(new DOMException('Narration playback stopped', 'AbortError'));
  }

  /** Only an explicit visibility pause suspends progress checks. */
  pause(): void {
    if (this.#stage === 'paused' || this.#stage === 'settled') return;
    ++this.#attempt;
    this.#clearTimers();
    this.#stage = 'paused';
    this.audio.pause();
    this.observe?.({ kind: 'interrupted' });
  }

  /** Ignore foreground events that do not follow a visibility pause. */
  resume(): void {
    if (this.#stage !== 'paused') return;
    if (this.#loaded) this.#start(true);
    else this.load();
  }
}

/** Reuse the gesture-authorized element, never the previous clip's lifecycle. */
export class WebAudioStrategy {
  #audioElement: HTMLAudioElement | null = null;
  #volume = 1;
  #playback: Playback | null = null;
  #hidden = false;
  #release: (() => void) | undefined;

  /** Only a natural end resolves. Failure and cancellation reject. */
  play(url: string, observe?: PlaybackObserver): Promise<void> {
    this.stop();
    return new Promise<void>((resolve, reject) => {
      const audio = (this.#audioElement ??= getUnlockedAudioElement() ?? new Audio());
      audio.volume = this.#volume;
      const playback = new Playback(
        audio,
        url,
        (error) => {
          this.#playback = null;
          if (error) {
            reject(error);
            this.#reset();
          } else resolve();
        },
        observe,
      );
      this.#playback = playback;
      if (this.#hidden) playback.pause();
      else playback.load();
    });
  }

  #reset(): void {
    const audio = this.#audioElement;
    if (!audio) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  /** Release pending work before replacing the source. */
  stop(): void {
    if (this.#playback) this.#playback.cancel();
    else this.#reset();
  }

  /** Suspend foreground audio while the page is hidden. */
  pause(): void {
    this.#hidden = true;
    this.#playback?.pause();
  }

  /** Resume the current clip on return. */
  resume(): void {
    this.#hidden = false;
    this.#playback?.resume();
  }

  /** Playback volume (0.0–1.0), applied to the current element and every later play. */
  setVolume(volume: number): void {
    this.#volume = Math.max(0, Math.min(1, volume));
    if (this.#audioElement) this.#audioElement.volume = this.#volume;
  }

  /** Replace the public board as one lease, keeping unchanged URLs in flight. */
  preload(urls: readonly string[]): void {
    const opening = prepareAudio(urls.slice(0, 1), 'opening narration', 'current');
    const remaining = prepareAudio(urls.slice(1), 'board narration', 'next');
    this.#release?.();
    this.#release = () => {
      opening.release();
      remaining.release();
    };
  }

  /** Active playback owns its object URL until cancellation or a natural end. */
  clearPreloaded(): void {
    this.#release?.();
    this.#release = undefined;
    audioLog.debug('WebAudioStrategy: preloaded audio cleared');
  }
}
