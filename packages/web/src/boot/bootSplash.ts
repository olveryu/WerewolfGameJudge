import type { BootProgressMilestone } from './bootProgress';

/**
 * Boot splash driver. The build loads it as its own module script ahead of the app entry
 * (build-plugins/bootSplash.ts), so it runs while the entry's module graph downloads. It weighs
 * resource progress by the gzip bytes of #boot-assets, then follows startup milestones. It also
 * shows offline and failed-resource hints and goes quiet once the app removes the splash.
 */

interface BootAsset {
  readonly url: string;
  readonly bytes: number;
}

const OFFLINE_HINT = '当前无网络连接，请检查网络后刷新';
const RESOURCE_FAILED_HINT = '部分资源加载失败，请刷新重试';
const RESOURCE_PROGRESS_MAX = 90;
const STARTUP_PROGRESS: Record<BootProgressMilestone, number> = {
  'environment-ready': 95,
  'app-ready': 100,
};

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
const statusText = requireElement('boot-status');
const hint = requireElement('boot-hint');
let currentPercent = 0;

function updateProgress(percent: number, label: string): void {
  if (!splash.isConnected || percent < currentPercent) return;
  currentPercent = percent;
  progress.value = percent;
  statusText.textContent = `${label} ${percent}%`;
}

function showHint(message: string): void {
  hint.textContent = message;
  hint.hidden = false;
  splash.dataset.stalled = '';
}

function trackProgress(assets: readonly BootAsset[]): void {
  const pendingBytes = new Map(
    assets.map((asset) => [new URL(asset.url, document.baseURI).href, asset.bytes]),
  );
  const totalBytes = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  let loadedBytes = 0;

  updateProgress(0, '加载中…');

  const record = (entries: readonly PerformanceEntry[]): void => {
    for (const entry of entries) {
      const bytes = pendingBytes.get(entry.name);
      if (bytes === undefined) continue;
      pendingBytes.delete(entry.name);
      loadedBytes += bytes;
    }
    if (pendingBytes.size === 0) {
      updateProgress(RESOURCE_PROGRESS_MAX, '正在启动…');
      return;
    }
    if (totalBytes > 0) {
      const percent = Math.floor((loadedBytes / totalBytes) * RESOURCE_PROGRESS_MAX);
      updateProgress(percent, '加载中…');
    }
  };

  const observer = new PerformanceObserver((list) => {
    if (splash.isConnected) record(list.getEntries());
    if (!splash.isConnected || pendingBytes.size === 0) observer.disconnect();
  });
  // `entryTypes` rather than `{ type, buffered }`: the latter needs Safari 14.1+, above the build floor.
  observer.observe({ entryTypes: ['resource'] });
  record(performance.getEntriesByType('resource'));
}

function isBootAsset(value: unknown): value is BootAsset {
  return (
    typeof value === 'object' &&
    value !== null &&
    'url' in value &&
    typeof value.url === 'string' &&
    'bytes' in value &&
    typeof value.bytes === 'number'
  );
}

/** Parses the build-generated #boot-assets list; a malformed list is a build bug and throws. */
function parseBootAssets(text: string): readonly BootAsset[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed) || !parsed.every(isBootAsset)) {
    throw new Error('#boot-assets is not a list of { url, bytes }');
  }
  return parsed;
}

const assetList = document.querySelector<HTMLScriptElement>('#boot-assets');
// The dev server has no build output to weigh, so progress runs in builds only.
if (assetList !== null) trackProgress(parseBootAssets(assetList.text));

window.addEventListener('boot-progress', (event) => {
  updateProgress(STARTUP_PROGRESS[event.detail], '正在启动…');
});

if (!navigator.onLine) showHint(OFFLINE_HINT);
window.addEventListener('offline', () => showHint(OFFLINE_HINT));
window.addEventListener('online', () => {
  hint.hidden = true;
});
// Capture phase: resource load errors do not bubble.
window.addEventListener(
  'error',
  (event) => {
    if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement) {
      showHint(navigator.onLine ? RESOURCE_FAILED_HINT : OFFLINE_HINT);
    }
  },
  true,
);

export {};
