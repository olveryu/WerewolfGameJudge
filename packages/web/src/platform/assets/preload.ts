import { createCorsImage, type ResponsiveImage } from '@/utils/corsImage';
import { assetLog } from '@/utils/logger';

export type ImageSource = string | ResponsiveImage;
export type Priority = 'later' | 'next' | 'current';
const rank = { later: 0, next: 1, current: 2 };
const CAPACITY = 5;
const TIMEOUT_MS = 30000;

type Resource =
  | { readonly kind: 'image'; readonly source: ImageSource }
  | { readonly kind: 'audio'; readonly url: string };

interface Job {
  readonly resource: Resource;
  readonly owners: Map<symbol, Priority>;
  readonly ready: Promise<{ ok: true } | { ok: false; error: unknown }>;
  readonly settle: (result: Awaited<Job['ready']>) => void;
  readonly reason: string;
  state: 'queued' | 'loading' | 'ready' | 'failed';
  controller?: AbortController;
  result?: HTMLImageElement | Blob;
}

const jobs = new Map<string, Job>();
let running = 0;

/** Include layout in the identity: the same srcset can select different files on two shelves. */
export function imageKey(source: ImageSource): string {
  return typeof source === 'string'
    ? source
    : JSON.stringify([source.src, source.srcSet, source.sizes]);
}

function priority(job: Job): number {
  const level = Math.max(...Array.from(job.owners.values(), (value) => rank[value]));
  return level === rank.current && job.resource.kind === 'audio' ? level + 1 : level;
}

async function load(job: Job, signal: AbortSignal): Promise<HTMLImageElement | Blob> {
  const { resource } = job;
  if (resource.kind === 'audio') {
    const response = await fetch(resource.url, { signal, cache: 'force-cache' });
    if (!response.ok) throw new Error(`Audio preload HTTP ${response.status}`);
    const data = await response.blob();
    if (!data.size) throw new Error('Empty audio response');
    return data;
  }
  const image = createCorsImage(
    resource.source,
    priority(job) === rank.current ? undefined : 'low',
  );
  // Chromium can leave decode() pending indefinitely after a detached image loses its src.
  return new Promise<HTMLImageElement>((resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(new DOMException('Image preparation interrupted', 'AbortError'));
        image.removeAttribute('srcset');
        image.removeAttribute('src');
      },
      { once: true },
    );
    image.decode().then(() => resolve(image), reject);
  });
}

async function run(job: Job): Promise<void> {
  running++;
  job.state = 'loading';
  const controller = new AbortController();
  job.controller = controller;
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const result = await load(job, controller.signal);
    if (controller.signal.aborted) throw new Error('Asset preparation interrupted');
    job.result = result;
    job.state = 'ready';
    job.settle({ ok: true });
  } catch (error) {
    job.state = 'failed';
    if (job.owners.size > 0) {
      const { resource, reason } = job;
      if (resource.kind === 'image') {
        assetLog.warn('Image warm-up failed', { url: imageKey(resource.source), reason }, error);
      } else {
        assetLog.warn('Audio warm-up failed', { url: resource.url, reason }, error);
      }
    }
    job.settle({ ok: false, error });
  } finally {
    clearTimeout(timer);
    job.controller = undefined;
    running--;
    pump();
  }
}

function pump(): void {
  while (running < CAPACITY) {
    let best: Job | undefined;
    let highest = -1;
    for (const job of jobs.values()) {
      if (job.state !== 'queued') continue;
      const value = priority(job);
      if (value > highest) {
        highest = value;
        best = job;
      }
    }
    // Keep a slot for a newly selected board or opening cue.
    if (!best || (highest === rank.later && running >= CAPACITY - 1)) return;
    void run(best);
  }
}

function createJob(resource: Resource, reason: string): Job {
  let settle!: Job['settle'];
  const ready: Job['ready'] = new Promise((done) => {
    settle = done;
  });
  return { resource, reason, ready, settle, owners: new Map(), state: 'queued' };
}

function acquire(resources: readonly Resource[], reason: string, level: Priority) {
  const owner = Symbol(reason);
  const held = new Map<string, Job>();
  function connect() {
    for (const resource of resources) {
      const key = resource.kind === 'audio' ? `audio:${resource.url}` : imageKey(resource.source);
      let job = jobs.get(key);
      if (!job || job.state === 'failed') {
        job = createJob(resource, reason);
        jobs.set(key, job);
      }
      held.get(key)?.owners.delete(owner);
      job.owners.set(owner, level);
      held.set(key, job);
    }
    pump();
  }
  // Speculation logs at the job boundary. Required consumers still receive the rejection.
  function ready() {
    return Promise.all(
      Array.from(held.values(), async (job) => {
        const result = await job.ready;
        if (!result.ok) throw result.error;
      }),
    );
  }
  connect();
  window.addEventListener('online', connect);
  function release(): void {
    window.removeEventListener('online', connect);
    for (const job of held.values()) job.owners.delete(owner);
    // StrictMode and page handoffs can reclaim a job in the same commit.
    queueMicrotask(() => {
      for (const [key, job] of held) {
        if (job.owners.size || jobs.get(key) !== job) continue;
        jobs.delete(key);
        job.controller?.abort();
        if (job.state === 'queued')
          job.settle({ ok: false, error: new DOMException('Scene released', 'AbortError') });
      }

      held.clear();
    });
  }
  return { ready, release };
}

/** A reveal can reuse the public scene's decoded image without creating a private probe. */
export function decodedImage(url: string): HTMLImageElement | undefined {
  const result = jobs.get(url)?.result;
  return result instanceof HTMLImageElement ? result : undefined;
}

/** Hold decoded candidates only while a scene can show them. */
export function prepareImages(sources: readonly ImageSource[], reason: string, level: Priority) {
  return acquire(
    sources.map((source) => ({ kind: 'image', source })),
    reason,
    level,
  );
}

/** Hold encoded bytes, not a second set of players or decoded PCM. */
export function prepareAudio(urls: readonly string[], reason: string, level: Priority) {
  return acquire(
    urls.map((url) => ({ kind: 'audio', url })),
    reason,
    level,
  );
}

/** Pin the bytes for just this playback, independently of changes to the public board. */
export function playbackUrl(url: string): string {
  const result = jobs.get(`audio:${url}`)?.result;
  return result instanceof Blob ? URL.createObjectURL(result) : url;
}
