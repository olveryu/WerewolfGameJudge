import { watchSeatGeometry } from '@/scene/watchSeatGeometry';

/** jsdom lays nothing out: mark `element` as rendered. */
function markLaidOut(element: HTMLElement) {
  Object.defineProperty(element, 'offsetParent', { value: document.body, configurable: true });
}

/** jsdom lays nothing out: mark `element` as not rendered (`display: none`). */
function markHidden(element: HTMLElement) {
  Object.defineProperty(element, 'offsetParent', { value: null, configurable: true });
}

/** The callback of the most recently created ResizeObserver, delivered by hand. */
let deliverResize: () => void;

/** A page whose scene host lies beside the scroller, as on the appearance page. */
function mountPage() {
  const body = document.createElement('div');
  const host = document.createElement('div');
  const scroller = document.createElement('div');
  const tile = document.createElement('span');
  scroller.append(tile);
  body.append(host, scroller);
  document.body.append(body);
  markLaidOut(host);
  markLaidOut(tile);
  return { body, host, scroller, tile };
}

describe('watchSeatGeometry', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          deliverResize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('re-aligns when a scroller beside the host scrolls', () => {
    const { host, scroller, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    scroller.dispatchEvent(new Event('scroll'));
    expect(align).toHaveBeenCalledTimes(1);

    stop();
    scroller.dispatchEvent(new Event('scroll'));
    expect(align).toHaveBeenCalledTimes(1);
  });

  it('re-aligns when content inserted above the tile moves it', async () => {
    const { host, scroller, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    scroller.prepend(document.createElement('p'));
    await Promise.resolve();
    expect(align).toHaveBeenCalledTimes(1);

    stop();
  });

  it('skips a tile that has left the document', async () => {
    const { body, host, scroller, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    tile.remove();
    await Promise.resolve();
    body.dispatchEvent(new Event('scroll'));
    scroller.dispatchEvent(new Event('scroll'));
    expect(align).not.toHaveBeenCalled();

    stop();
  });

  it('re-aligns on a resize while the seat is rendered', () => {
    const { host, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    deliverResize();
    expect(align).toHaveBeenCalledTimes(1);

    stop();
  });

  it('skips a resize reported for a tile that has left the document', () => {
    const { host, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    tile.remove();
    deliverResize();
    expect(align).not.toHaveBeenCalled();

    stop();
  });

  it('skips a resize while the tile is hidden and re-aligns once it is shown again', () => {
    const { host, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    markHidden(tile);
    deliverResize();
    expect(align).not.toHaveBeenCalled();

    markLaidOut(tile);
    deliverResize();
    expect(align).toHaveBeenCalledTimes(1);

    stop();
  });

  it('skips a resize while the host is hidden', () => {
    const { host, tile } = mountPage();
    const align = vi.fn();
    const stop = watchSeatGeometry([tile], host, align);

    markHidden(host);
    deliverResize();
    expect(align).not.toHaveBeenCalled();

    stop();
  });
});
