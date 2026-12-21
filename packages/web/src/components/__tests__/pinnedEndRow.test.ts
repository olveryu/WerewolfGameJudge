import { afterEach, describe, expect, it, vi } from 'vitest';

import { trackPinnedEndRow } from '@/components/pinnedEndRow';

describe('trackPinnedEndRow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('writes the row height on its scroller as the bottom scroll padding and clears it on cleanup', () => {
    let notify: () => void = () => {
      throw new Error('observer was never created');
    };
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe(): void {}
        disconnect = disconnect;
      },
    );
    const scroller = document.createElement('div');
    scroller.toggleAttribute('data-pinned-end-scroller', true);
    const row = document.createElement('div');
    scroller.append(row);
    Object.defineProperty(row, 'offsetHeight', { value: 76 });

    const cleanup = trackPinnedEndRow(row);
    notify();

    expect(scroller.style.getPropertyValue('--pinned-end-row-size')).toBe('76px');
    cleanup();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(scroller.style.getPropertyValue('--pinned-end-row-size')).toBe('');
  });

  it('fails fast on a row without a scroller', () => {
    expect(() => trackPinnedEndRow(document.createElement('div'))).toThrow(/FAIL-FAST/);
  });

  it('fails fast on a parent not marked as the scroller', () => {
    const row = document.createElement('div');
    document.createElement('div').append(row);
    expect(() => trackPinnedEndRow(row)).toThrow(/FAIL-FAST/);
  });
});
