import type { BootProgressMilestone } from './bootProgress';

/**
 * Boot splash driver. The build loads it as its own module script ahead of the app
 * (build-plugins/bootSplash.ts) and replaces the app's start-up script tags with
 * `<link rel=preload as=fetch crossorigin>`. This driver reads those preloaded responses as
 * streams, so the bar follows the bytes actually received, and adds the app entry's
 * `<script type=module>` once every file is in: the script then runs from the HTTP cache. Reading
 * the bytes while a static `<script>` loads the same URL downloads it twice in WebKit, which is
 * why the driver, not the HTML, starts the app.
 *
 * One bar runs from 0 to 100: the download fills 0–90, then the real start-up milestones take it
 * to 95 (`environment-ready`) and 100 (`app-ready`) while the label names where the app is going.
 */

interface BootFile {
  readonly url: string;
  /** Size on the wire (gzip), which the label shows. */
  readonly bytes: number;
  /** Size of the body the stream yields, which the bar is weighed by. */
  readonly decodedBytes: number;
}

interface BootAssets {
  /** The app entry, added as a module script once every file is in. */
  readonly entry: string;
  readonly files: readonly BootFile[];
}

type BootPhase = 'downloading' | 'entering';

const DOWNLOAD_LABEL = '下载游戏';
const HOME_LABEL = '进入首页';
const PAGE_LABEL = '进入游戏';
/**
 * A failure hint, phrase by phrase. A hint that needs two lines breaks between its phrases, at the
 * `<wbr>` renderPhase puts there, and never inside one (bootSplash.css `.boot-hint`).
 */
type BootHint = readonly [string, ...string[]];

const OFFLINE_HINT: BootHint = ['当前无网络连接，', '请检查网络后刷新'];
const RESOURCE_FAILED_HINT: BootHint = ['部分资源加载失败，', '请刷新重试'];
const DOWNLOAD_PROGRESS_MAX = 90;
const STARTUP_PROGRESS: Record<BootProgressMilestone, number> = {
  'environment-ready': 95,
  'app-ready': 100,
};
const BYTES_PER_MB = 1_000_000;
const ROOM_PATH = /^\/room\/([^/]+)/;

function requireElement(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`index.html is missing #${id}`);
  return element;
}

function requireProgressElement(): HTMLProgressElement {
  const element = document.getElementById('boot-progress');
  if (!(element instanceof HTMLProgressElement)) {
    throw new Error('index.html is missing #boot-progress');
  }
  return element;
}

const splash = requireElement('boot-splash');
const progress = requireProgressElement();
const stageText = requireElement('boot-stage');
const percentText = requireElement('boot-percent');
const hint = requireElement('boot-hint');
const refresh = requireElement('boot-refresh');
// Polite announcements of a phase change only: the label under the bar changes on every chunk.
const announcer = requireElement('boot-announce');
let currentPercent = 0;
let phase: BootPhase = 'downloading';
let loadFailed = false;
let offline = !navigator.onLine;

/** Where the app opens: the room the link names, home, or any other page. */
function enteringLabel(): string {
  const roomCode = ROOM_PATH.exec(location.pathname)?.[1];
  if (roomCode !== undefined) return `进入房间 ${roomCode}`;
  return location.pathname === '/' ? HOME_LABEL : PAGE_LABEL;
}

function renderPhase(): void {
  splash.dataset.phase = loadFailed || offline ? 'failed' : phase;
  const message = offline ? OFFLINE_HINT : loadFailed ? RESOURCE_FAILED_HINT : null;
  hint.hidden = message === null;
  // The refresh is the one way on once loading has failed: the stage's large primary key then, a
  // quiet secondary one while loading only stalls (the shared Button sheet's variants and sizes).
  refresh.dataset.variant = message === null ? 'stage-secondary' : 'stage-primary';
  refresh.dataset.size = message === null ? 'md' : 'lg';
  if (message === null) return;
  hint.replaceChildren(
    ...message.flatMap((phrase, index) =>
      index === 0 ? [phrase] : [document.createElement('wbr'), phrase],
    ),
  );
  splash.dataset.stalled = '';
}

function show(percent: number, label: string, nextPhase: BootPhase): void {
  if (!splash.isConnected || percent < currentPercent) return;
  currentPercent = percent;
  progress.value = percent;
  percentText.textContent = `${percent}%`;
  stageText.textContent = label;
  if (nextPhase !== phase) announcer.textContent = label;
  phase = nextPhase;
  renderPhase();
}

function formatMegabytes(bytes: number): string {
  return (bytes / BYTES_PER_MB).toFixed(1);
}

async function readFile(file: BootFile, onChunk: (byteLength: number) => void): Promise<void> {
  // The request mode of the preload and the module script (CORS, credentials same-origin): only a
  // matching request reuses the in-flight preload, and the module script then hits the same
  // HTTP-cache entry.
  const response = await fetch(file.url, { mode: 'cors', credentials: 'same-origin' });
  if (!response.ok) throw new Error(`${file.url} answered HTTP ${response.status}`);
  if (response.body === null) throw new Error(`${file.url} answered without a body`);
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    onChunk(value.byteLength);
  }
}

function startApp(entry: string): void {
  const script = document.createElement('script');
  script.type = 'module';
  script.crossOrigin = 'anonymous';
  script.src = entry;
  document.head.append(script);
}

async function loadApp(assets: BootAssets): Promise<void> {
  const decodedTotal = assets.files.reduce((sum, file) => sum + file.decodedBytes, 0);
  const wireTotal = assets.files.reduce((sum, file) => sum + file.bytes, 0);
  const totalLabel = formatMegabytes(wireTotal);
  let received = 0;
  const showDownload = (): void => {
    const share = received / decodedTotal;
    show(
      Math.floor(share * DOWNLOAD_PROGRESS_MAX),
      `${DOWNLOAD_LABEL} ${formatMegabytes(share * wireTotal)} / ${totalLabel} MB`,
      'downloading',
    );
  };
  showDownload();
  await Promise.all(
    assets.files.map((file) =>
      readFile(file, (byteLength) => {
        received += byteLength;
        showDownload();
      }),
    ),
  );
  show(DOWNLOAD_PROGRESS_MAX, enteringLabel(), 'entering');
  startApp(assets.entry);
}

function isByteCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isBootFile(value: unknown): value is BootFile {
  return (
    typeof value === 'object' &&
    value !== null &&
    'url' in value &&
    typeof value.url === 'string' &&
    value.url.trim() !== '' &&
    'bytes' in value &&
    isByteCount(value.bytes) &&
    'decodedBytes' in value &&
    isByteCount(value.decodedBytes)
  );
}

function isBootAssets(value: unknown): value is BootAssets {
  return (
    typeof value === 'object' &&
    value !== null &&
    'entry' in value &&
    typeof value.entry === 'string' &&
    'files' in value &&
    Array.isArray(value.files) &&
    value.files.length > 0 &&
    value.files.every(isBootFile) &&
    value.files.some((file) => file.url === value.entry)
  );
}

function markLoadFailed(): void {
  loadFailed = true;
  renderPhase();
}

/** Manifest errors occur before the download promise exists. Show recovery before rethrowing. */
function parseBootAssets(text: string): BootAssets {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isBootAssets(parsed)) {
      throw new Error('#boot-assets is not { entry, files: [{ url, bytes, decodedBytes }] }');
    }
    return parsed;
  } catch (error) {
    markLoadFailed();
    throw error;
  }
}

window.addEventListener('boot-progress', (event) => {
  show(STARTUP_PROGRESS[event.detail], enteringLabel(), 'entering');
});

renderPhase();
window.addEventListener('offline', () => {
  offline = true;
  renderPhase();
});
window.addEventListener('online', () => {
  offline = false;
  renderPhase();
});
// Capture phase: resource load errors do not bubble.
window.addEventListener(
  'error',
  (event) => {
    if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement) {
      markLoadFailed();
    }
  },
  true,
);

const assetList = document.querySelector<HTMLScriptElement>('#boot-assets');
// The dev server serves index.html with its own entry script and nothing to weigh, so the driver
// loads the app in builds only.
if (assetList !== null) {
  loadApp(parseBootAssets(assetList.text)).catch((error: unknown) => {
    markLoadFailed();
    // The app never starts, so no logger exists yet: the rejection reaches the browser console
    // (and the WeChat web inspector) with the file and status that failed.
    throw new Error('Boot splash could not load the app', { cause: error });
  });
}

export {};
