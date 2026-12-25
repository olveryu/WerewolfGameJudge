// @vitest-environment-options {"url": "https://werewolfgamer.com/"}
import { reportBootProgress } from '@/boot/bootProgress';
import { dismissBootSplash } from '@/boot/dismissBootSplash';

const SPLASH_MARKUP = `
  <div id="boot-splash">
    <progress id="boot-progress" max="100" value="0" aria-labelledby="boot-stage"></progress>
    <p><span id="boot-stage">下载游戏</span><span id="boot-percent">0%</span></p>
    <p id="boot-announce" aria-live="polite"></p>
    <p id="boot-hint" hidden></p>
    <a id="boot-refresh" href="" data-variant="stage-secondary" data-size="md">刷新页面</a>
  </div>`;

const ENTRY = 'https://cdn.example/assets/index.js';
const VENDOR = 'https://cdn.example/assets/vendor.js';
const ENTRY_FILE = { url: ENTRY, bytes: 1_500_000, decodedBytes: 1000 };
const ASSETS = {
  entry: ENTRY,
  files: [ENTRY_FILE, { url: VENDOR, bytes: 300_000, decodedBytes: 1000 }],
};

/** A response body the test feeds chunk by chunk. */
class Body {
  readonly stream: ReadableStream<Uint8Array>;
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;

  constructor() {
    this.stream = new ReadableStream({
      start: (controller) => {
        this.controller = controller;
      },
    });
  }

  private requireController(): ReadableStreamDefaultController<Uint8Array> {
    if (this.controller === null) throw new Error('stream not started');
    return this.controller;
  }

  push(byteLength: number): void {
    this.requireController().enqueue(new Uint8Array(byteLength));
  }

  end(): void {
    this.requireController().close();
  }

  fail(): void {
    this.requireController().error(new TypeError('network error'));
  }
}

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let bodies = new Map<string, Body>();

function body(url: string): Body {
  const found = bodies.get(url);
  if (found === undefined) throw new Error(`${url} was not requested`);
  return found;
}

/** Lets the stream reads and the driver's awaits run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Mounts the splash markup, with `assets` as the #boot-assets JSON unless null, and runs the driver. */
async function startSplash(assets: unknown, path = '/'): Promise<void> {
  window.history.replaceState(null, '', path);
  document.head.innerHTML = '';
  document.body.innerHTML = SPLASH_MARKUP;
  if (assets !== null) {
    const assetList = document.createElement('script');
    assetList.type = 'application/json';
    assetList.id = 'boot-assets';
    assetList.text = JSON.stringify(assets);
    document.head.append(assetList);
  }
  bodies = new Map();
  fetchMock.mockImplementation((url) => {
    const next = new Body();
    bodies.set(url, next);
    return Promise.resolve(new Response(next.stream));
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.resetModules();
  await import('@/boot/bootSplash');
  await settle();
}

async function finishDownload(): Promise<void> {
  for (const url of [ENTRY, VENDOR]) {
    body(url).push(1000);
    body(url).end();
  }
  await settle();
}

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`#${id} missing`);
  return found;
}

/** The refresh key's look: the shared Button sheet's variant and size. */
function expectRefreshKey(variant: string, size: string): void {
  const { dataset } = element('boot-refresh');
  expect({ variant: dataset.variant, size: dataset.size }).toEqual({ variant, size });
}

function shown(): { stage: string | null; percent: string | null; value: string | null } {
  return {
    stage: element('boot-stage').textContent,
    percent: element('boot-percent').textContent,
    value: element('boot-progress').getAttribute('value'),
  };
}

function appScripts(): HTMLScriptElement[] {
  return [...document.head.querySelectorAll<HTMLScriptElement>('script[src]')];
}

describe('boot splash', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('reads every start-up script in the request mode of its preload and module script', async () => {
    await startSplash(ASSETS);

    expect(fetchMock.mock.calls).toEqual([
      [ENTRY, { mode: 'cors', credentials: 'same-origin' }],
      [VENDOR, { mode: 'cors', credentials: 'same-origin' }],
    ]);
    expect(shown()).toEqual({ stage: '下载游戏 0.0 / 1.8 MB', percent: '0%', value: '0' });
    expect(element('boot-splash').dataset.phase).toBe('downloading');
  });

  it('fills 0–90 by the bytes received and shows them as the size on the wire', async () => {
    await startSplash(ASSETS);

    body(ENTRY).push(400);
    body(VENDOR).push(100);
    await settle();

    expect(shown()).toEqual({ stage: '下载游戏 0.5 / 1.8 MB', percent: '22%', value: '22' });
    expect(appScripts()).toEqual([]);
    // Byte counts change on every chunk; only a phase change is announced.
    expect(element('boot-announce').textContent).toBe('');
  });

  it('starts the app once every script is in and names home as where it goes', async () => {
    await startSplash(ASSETS);

    await finishDownload();

    expect(shown()).toEqual({ stage: '进入首页', percent: '90%', value: '90' });
    expect(element('boot-splash').dataset.phase).toBe('entering');
    expect(element('boot-announce').textContent).toBe('进入首页');
    expect(appScripts()).toHaveLength(1);
    const [script] = appScripts();
    expect(script?.src).toBe(ENTRY);
    expect(script?.type).toBe('module');
    expect(script?.crossOrigin).toBe('anonymous');
  });

  it('names the room a room link opens, and any other page as the game', async () => {
    await startSplash(ASSETS, '/room/4827');
    await finishDownload();
    expect(element('boot-stage').textContent).toBe('进入房间 4827');

    await startSplash(ASSETS, '/gacha');
    await finishDownload();
    expect(element('boot-stage').textContent).toBe('进入游戏');
  });

  it('takes the rest of the bar from the start-up milestones without moving backwards', async () => {
    await startSplash(ASSETS);
    await finishDownload();

    reportBootProgress('environment-ready');
    expect(shown()).toEqual({ stage: '进入首页', percent: '95%', value: '95' });

    reportBootProgress('app-ready');
    expect(shown()).toEqual({ stage: '进入首页', percent: '100%', value: '100' });

    reportBootProgress('environment-ready');
    expect(shown().percent).toBe('100%');
  });

  it('follows the milestones alone on the dev server, which has no asset list', async () => {
    await startSplash(null);

    expect(fetchMock).not.toHaveBeenCalled();
    reportBootProgress('environment-ready');
    expect(shown()).toEqual({ stage: '进入首页', percent: '95%', value: '95' });
  });

  it.each([
    { entry: ENTRY, files: [{ url: ENTRY, bytes: 1 }] },
    { entry: ENTRY, files: [{ ...ENTRY_FILE, decodedBytes: 0 }] },
    { entry: VENDOR, files: [ENTRY_FILE] },
  ])('offers recovery before rejecting invalid boot assets %#', async (assets) => {
    await expect(startSplash(assets)).rejects.toThrow(
      '#boot-assets is not { entry, files: [{ url, bytes, decodedBytes }] }',
    );
    expect(element('boot-splash').dataset.phase).toBe('failed');
    expect(element('boot-hint').hidden).toBe(false);
    expectRefreshKey('stage-primary', 'lg');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('when a start-up script does not load', () => {
    const rejections: unknown[] = [];
    let runnerListeners: NodeJS.UnhandledRejectionListener[] = [];
    const capture = (reason: unknown): void => {
      rejections.push(reason);
    };

    // The driver rethrows so the failure reaches the browser console; capture that rejection here
    // instead of letting the runner fail on it.
    beforeEach(() => {
      rejections.length = 0;
      runnerListeners = process.listeners('unhandledRejection');
      process.removeAllListeners('unhandledRejection');
      process.on('unhandledRejection', capture);
    });

    afterEach(() => {
      process.off('unhandledRejection', capture);
      for (const listener of runnerListeners) process.on('unhandledRejection', listener);
    });

    function expectFailed(): void {
      expect(element('boot-splash').dataset.phase).toBe('failed');
      expect(element('boot-hint').hidden).toBe(false);
      expect(element('boot-hint').textContent).toBe('部分资源加载失败，请刷新重试');
      // The hint may break only between its phrases (bootSplash.css `.boot-hint`).
      expect(element('boot-hint').innerHTML).toBe('部分资源加载失败，<wbr>请刷新重试');
      expect(element('boot-splash').dataset.stalled).toBe('');
      expectRefreshKey('stage-primary', 'lg');
      expect(appScripts()).toEqual([]);
    }

    it('fails on an HTTP error and reports the file and status', async () => {
      fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
      await startSplash({ entry: ENTRY, files: [ENTRY_FILE] });
      await settle();

      expectFailed();
      expect(rejections).toHaveLength(1);
      expect(rejections[0]).toBeInstanceOf(Error);
      expect(rejections[0]).toMatchObject({
        message: 'Boot splash could not load the app',
        cause: new Error(`${ENTRY} answered HTTP 404`),
      });
    });

    it('fails when the download breaks off', async () => {
      await startSplash(ASSETS);
      body(ENTRY).push(400);
      body(ENTRY).fail();
      await settle();
      await settle();

      expectFailed();
      expect(rejections).toHaveLength(1);
    });
  });

  it('marks the load failed when the app script itself fails', async () => {
    await startSplash(ASSETS);
    await finishDownload();

    appScripts()[0]?.dispatchEvent(new Event('error'));

    expect(element('boot-splash').dataset.phase).toBe('failed');
    expect(element('boot-hint').textContent).toBe('部分资源加载失败，请刷新重试');
  });

  it('shows the offline hint while offline and returns to the phase back online', async () => {
    await startSplash(ASSETS);

    window.dispatchEvent(new Event('offline'));
    expect(element('boot-splash').dataset.phase).toBe('failed');
    expect(element('boot-hint').textContent).toBe('当前无网络连接，请检查网络后刷新');
    expect(element('boot-hint').innerHTML).toBe('当前无网络连接，<wbr>请检查网络后刷新');
    expect(element('boot-splash').dataset.stalled).toBe('');
    expectRefreshKey('stage-primary', 'lg');

    window.dispatchEvent(new Event('online'));
    expect(element('boot-hint').hidden).toBe(true);
    expect(element('boot-splash').dataset.phase).toBe('downloading');
    expectRefreshKey('stage-secondary', 'md');
  });

  it('stops updating once the splash is removed', async () => {
    await startSplash(ASSETS);
    const percent = element('boot-percent');
    element('boot-splash').remove();

    await finishDownload();

    expect(percent.textContent).toBe('0%');
  });

  it('fades the splash out and removes it when its own transition ends', () => {
    document.body.innerHTML = SPLASH_MARKUP;
    const splash = element('boot-splash');

    dismissBootSplash();
    expect(splash.classList.contains('boot-splash-leaving')).toBe(true);

    element('boot-progress').dispatchEvent(new Event('transitionend', { bubbles: true }));
    expect(splash.isConnected).toBe(true);

    splash.dispatchEvent(new Event('transitionend'));
    expect(splash.isConnected).toBe(false);
  });
});
