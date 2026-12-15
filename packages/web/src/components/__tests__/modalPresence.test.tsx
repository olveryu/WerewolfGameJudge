/** The open-modal registry and the two roots that write it (`AppDialog.Root`, `AppDrawer.Root`). */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { AppDialog, AppDrawer } from '@/components/AppDialog';
import { modalPresenceStore, openModalNames, registerOpenModal } from '@/components/modalPresence';
import { debugLogStore } from '@/utils/debugLogStore';

let addLog: MockInstance<typeof debugLogStore.addLog>;

beforeEach(() => {
  addLog = vi.spyOn(debugLogStore, 'addLog');
});

afterEach(() => {
  addLog.mockRestore();
});

/** The registry's log lines since the test began. */
const presenceLines = (): string[] =>
  addLog.mock.calls.flatMap(([line]) => (line.startsWith('[ModalPresence] ') ? [line] : []));

describe('registerOpenModal', () => {
  it('replaces the snapshot on every change and counts each change in its version', () => {
    const start = modalPresenceStore.getSnapshot();
    expect(start.open).toBe(false);
    const closeFirst = registerOpenModal('first');
    const afterFirst = modalPresenceStore.getSnapshot();
    const closeSecond = registerOpenModal('second');
    closeFirst();
    const afterOneClosed = modalPresenceStore.getSnapshot();
    closeSecond();
    const end = modalPresenceStore.getSnapshot();
    expect(afterFirst).not.toBe(start);
    expect([afterFirst, afterOneClosed, end].map(({ version, open }) => [version, open])).toEqual([
      [start.version + 1, true],
      [start.version + 3, true],
      [start.version + 4, false],
    ]);
    // A snapshot handed out stays as it was.
    expect(start).toEqual({ version: start.version, open: false });
    expect(presenceLines()).toEqual([
      '[ModalPresence] modal opened {"name":"first","open":["first"]}',
      '[ModalPresence] modal opened {"name":"second","open":["first","second"]}',
      '[ModalPresence] modal closed {"name":"first","open":["second"]}',
      '[ModalPresence] modal closed {"name":"second","open":[]}',
    ]);
  });

  it('notifies each subscriber once per change', () => {
    const listener = vi.fn();
    const stop = modalPresenceStore.subscribe(listener);
    registerOpenModal('probe')();
    stop();
    registerOpenModal('probe')();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe.each([
  ['AppDialog.Root', AppDialog.Root],
  ['AppDrawer.Root', AppDrawer.Root],
] as const)('%s', (_name, root) => {
  // JSX needs a capitalised name; the rule wants camelCase parameters.
  const DialogRoot = root;

  it('registers while open, under its logName', () => {
    const view = render(<DialogRoot open={false} logName="详情" />);
    expect(openModalNames()).toEqual([]);
    view.rerender(<DialogRoot open logName="详情" />);
    expect(openModalNames()).toEqual(['详情']);
    view.rerender(<DialogRoot open={false} logName="详情" />);
    expect(openModalNames()).toEqual([]);
    expect(presenceLines()).toEqual([
      '[ModalPresence] modal opened {"name":"详情","open":["详情"]}',
      '[ModalPresence] modal closed {"name":"详情","open":[]}',
    ]);
  });

  it('unregisters when unmounted while open', () => {
    const view = render(<DialogRoot open logName="详情" />);
    view.unmount();
    expect(openModalNames()).toEqual([]);
    expect(modalPresenceStore.getSnapshot().open).toBe(false);
  });

  it('logs a rename while open as a closed / opened pair, staying open', () => {
    const view = render(<DialogRoot open logName="AlertDialog「离开房间」" />);
    const before = modalPresenceStore.getSnapshot().version;
    view.rerender(<DialogRoot open logName="AlertDialog「解散房间」" />);
    expect(modalPresenceStore.getSnapshot()).toEqual({ version: before + 2, open: true });
    expect(presenceLines().slice(-2)).toEqual([
      '[ModalPresence] modal closed {"name":"AlertDialog「离开房间」","open":[]}',
      '[ModalPresence] modal opened {"name":"AlertDialog「解散房间」","open":["AlertDialog「解散房间」"]}',
    ]);
    view.unmount();
  });
});
