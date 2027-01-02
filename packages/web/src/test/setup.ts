import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

import { settleUnmountedWork } from './settleUnmountedWork';

// jsdom has one document. Cross-page contention is exercised in Chromium.
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request: async (_name: string, _options: LockOptions, run: () => Promise<unknown>) => run(),
  },
});

// jsdom does not fetch or decode images.
HTMLImageElement.prototype.decode = async () => {};

// jsdom has no animation timeline; the document timeline's clock is the page's high-resolution
// time, as in a browser.
Object.defineProperty(document, 'timeline', {
  configurable: true,
  value: {
    get currentTime() {
      return performance.now();
    },
  },
});

// jsdom has no media queries; tests run as a device with no motion preference.
window.matchMedia = (query: string): MediaQueryList => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
});

// jsdom has no layout and no checkVisibility: an element is visible when it is in the document and
// no ancestor (itself included) is `hidden`. Tests that need another answer stub their own.
Element.prototype.checkVisibility = function checkVisibility(this: Element): boolean {
  return this.isConnected && this.closest('[hidden]') === null;
};

// jsdom has no layout, so no box ever resizes: an observer is created and never notified. Tests
// that drive a resize stub their own.
window.ResizeObserver = class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

// jsdom has no visual viewport; tests run with no on-screen keyboard (the visual viewport is the
// whole window). Tests that need a keyboard stub their own.
Object.defineProperty(window, 'visualViewport', {
  configurable: true,
  value: Object.assign(new EventTarget(), {
    get width() {
      return window.innerWidth;
    },
    get height() {
      return window.innerHeight;
    },
    offsetTop: 0,
    offsetLeft: 0,
    pageTop: 0,
    pageLeft: 0,
    scale: 1,
    onresize: null,
    onscroll: null,
    onscrollend: null,
  }),
});

// jsdom resolves neither `@property` nor `env()`: the safe-area insets the assistant bubble reads
// (`theme/tokens.css`) are set to the no-inset value a desktop browser computes.
for (const side of ['top', 'right', 'bottom', 'left']) {
  document.documentElement.style.setProperty(`--assistant-safe-${side}`, '0px');
}

// The room shell owns the one status bar above the seat board; any render that stacks a second one
// fails the test that produced it.
function findRoomWithStackedStatusBars(): Element | undefined {
  return Array.from(document.querySelectorAll('.room-board-column')).find(
    (room) => room.querySelectorAll('.room-compact-status').length > 1,
  );
}

afterEach(async () => {
  const stackedRoom = findRoomWithStackedStatusBars();
  cleanup();
  await settleUnmountedWork();
  if (stackedRoom !== undefined) {
    throw new Error('A room rendered more than one status bar above the seat board');
  }
});

// jsdom does no layout, so it has no scrolling.
Element.prototype.scrollIntoView = () => {};
