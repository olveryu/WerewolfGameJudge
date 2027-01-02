import { parseClientFrame } from '@game-judge/game-engine/platform/realtime/protocol';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { storage } from '@/platform/storage/localStorage';
import { createLinkHarness, flush } from '@/test-utils/roomLink';
import * as pipeline from '@/utils/errorPipeline';

import { frozenWork, openLocalWork, removeWork, workScope } from '../../services/localWork';
import { WorkCollection } from '../WorkCollection';

const display = { theme: 'storyrelay', subject: '故事', next: '收齐后续写', skipped: [] } as const;

function Wrapper({ children }: { children: ReactNode }) {
  const group = useKeyGroup('房间');
  return <KeyGroupProvider group={group}>{children}</KeyGroupProvider>;
}

it('resumes after socket-only loss once RoomLink has synced, without an online event', async () => {
  const { link, sockets, goLive } = createLinkHarness();
  const scope = workScope('socket');
  openLocalWork(scope, 0, { kind: 'text', text: 'locked' }).start();
  const upload = vi.fn(async () => true).mockResolvedValueOnce(false);
  const stage = () => (
    <WorkCollection
      {...display}
      scope={scope}
      live={link.getSnapshot().status.kind === 'live'}
      seats={[0, 1]}
      received={[1]}
      mine={0}
      bots={[]}
      upload={upload}
      skip={null}
    />
  );
  try {
    await goLive();
    const view = render(stage(), { wrapper: Wrapper });
    await screen.findByText('重新上传');
    sockets.latest().serverClose(1006);
    view.rerender(stage());
    expect(screen.getByText(/重连后自动补传/)).toBeVisible();
    link.retryNow();
    await flush();
    const socket = sockets.latest();
    socket.serverOpen();
    view.rerender(stage());
    expect(upload).toHaveBeenCalledTimes(1);
    const frame = parseClientFrame(JSON.parse(socket.sent[0] ?? '{}'));
    if (frame.type !== 'SYNC') throw new Error('Expected SYNC');
    socket.serverSend({
      type: 'SYNC_RESULT',
      requestId: frame.requestId,
      outcome: 'current',
      revision: 1,
    });
    view.rerender(stage());
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenLastCalledWith(0, null, { kind: 'text', text: 'locked' });
  } finally {
    link.close();
  }
});

it('freezes the last local draft across reconnect and never substitutes another seat, round or room', () => {
  const scope = workScope('game', 'room', 'user', 1, 1);
  const blank = { kind: 'text', text: '' } as const;
  const slot = openLocalWork(scope, 1, blank);
  slot.start();
  slot.save({ ...blank, text: '准备' });
  slot.save({ ...blank, text: '定稿' });
  expect(openLocalWork(scope, 1, blank).initial).toEqual({ ...blank, text: '定稿' });
  expect(frozenWork(scope, 1)).toEqual({ ...blank, text: '定稿' });
  expect(() => slot.save(blank)).toThrow('frozen');
  openLocalWork(scope, 2, blank, false).start();
  expect(frozenWork(scope, 2)).toBeNull();
  expect(frozenWork(workScope('game', 'room', 'user', 2, 1), 1)).toBeNull();
  expect(frozenWork(workScope('game', 'new', 'user', 1, 1), 1)).toBeNull();
  removeWork(scope, 1);
});

it('retries only the missing owned receipt, including explicit blank, without sending another player’s work', async () => {
  const scope = workScope('game', 'room', 'user', 2, 1);
  openLocalWork(scope, 0, { kind: 'text', text: '' }).start();
  const upload = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const props = {
    ...display,
    scope,
    seats: [0, 1, 2],
    received: [2],
    mine: 0,
    bots: [],
    upload,
    skip: null,
  };
  const view = render(<WorkCollection {...props} />, { wrapper: Wrapper });
  expect(await screen.findByText('重新上传')).toBeVisible();
  expect(upload).toHaveBeenCalledWith(0, null, { kind: 'text', text: '' });
  expect(screen.queryByText(/跳过/)).toBeNull();
  view.unmount();
  render(<WorkCollection {...props} />, { wrapper: Wrapper });
  await waitFor(() => expect(frozenWork(scope, 0)).toBeNull());
  expect(upload).toHaveBeenCalledTimes(2);
});

it('limits retries to three and does not overlap an in-flight upload on reconnect', async () => {
  vi.useFakeTimers();
  try {
    const scope = workScope('game', 'room', 'user', 3, 1);
    openLocalWork(scope, 0, { kind: 'text', text: '' }).start();
    const upload = vi.fn(async () => false);
    const props = {
      ...display,
      scope,
      seats: [0, 1],
      received: [],
      mine: 0,
      bots: [],
      upload,
      skip: null,
    };
    const view = render(<WorkCollection {...props} />, { wrapper: Wrapper });
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(upload).toHaveBeenCalledTimes(4);
    upload.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => window.setTimeout(() => resolve(true), 500)),
    );
    const reconnect = async () => {
      view.rerender(<WorkCollection {...props} live={false} />);
      view.rerender(<WorkCollection {...props} live />);
      await act(() => vi.advanceTimersByTimeAsync(0));
    };
    await reconnect();
    await reconnect();
    expect(upload).toHaveBeenCalledTimes(5);
    await act(() => vi.advanceTimersByTimeAsync(500));
    view.rerender(<WorkCollection {...props} received={[0]} />);
    await act(() => vi.advanceTimersByTimeAsync(60000));
    expect(upload).toHaveBeenCalledTimes(5);
    expect(frozenWork(scope, 0)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('does not schedule network retries or expose a retry button for a missing slot', async () => {
  const upload = vi.fn(async () => true);
  render(
    <WorkCollection
      {...display}
      scope={workScope('missing')}
      seats={[0]}
      mine={0}
      received={[]}
      bots={[]}
      upload={upload}
      skip={null}
    />,
    { wrapper: Wrapper },
  );
  expect(await screen.findByText(/请用原设备/)).toBeVisible();
  expect(screen.queryByText('重新上传')).toBeNull();
  expect(upload).not.toHaveBeenCalled();
});

it('counts only real receipts and never stamps a skipped author or a spectator', () => {
  const props = {
    ...display,
    scope: workScope('skipped'),
    seats: [0, 1, 2],
    received: [0, 1],
    skipped: [0],
    bots: [],
    upload: vi.fn(),
    skip: null,
  };
  const view = render(<WorkCollection {...props} mine={0} />, { wrapper: Wrapper });
  expect(screen.getByRole('status')).toHaveTextContent('已收 1/3 份 · 已跳过 1 份');
  expect(screen.getByText('本次已跳过')).toBeVisible();
  expect(screen.queryByText('我已交稿')).toBeNull();
  view.rerender(<WorkCollection {...props} mine={1} />);
  expect(screen.getByText('我已交稿')).toBeVisible();
  view.rerender(<WorkCollection {...props} mine={null} />);
  expect(screen.queryByText('我已交稿')).toBeNull();
  expect(screen.queryByText(/待收名单/)).toBeNull();
  expect(props.upload).not.toHaveBeenCalled();
});

it('uses the newest in-memory work on quota failure and warns once', () => {
  const scope = workScope('quota');
  const slot = openLocalWork(scope, 0, { kind: 'text', text: 'before' });
  slot.start();
  const report = vi.spyOn(pipeline, 'handleError').mockImplementation(() => {});
  const write = vi.spyOn(storage, 'set').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  try {
    slot.save({ kind: 'text', text: 'after' });
    expect(storage.getString(scope + 0)).toBeUndefined();
    expect(frozenWork(scope, 0)).toEqual({ kind: 'text', text: 'after' });
    expect(report).toHaveBeenCalledTimes(1);
  } finally {
    write.mockRestore();
    report.mockRestore();
    removeWork(scope, 0);
  }
});

it('expires at 48 hours and removes the record on read, not on a timer', () => {
  vi.useFakeTimers();
  try {
    const scope = workScope('expiry');
    openLocalWork(scope, 0, { kind: 'text', text: 'draft' }).start();
    vi.advanceTimersByTime(48 * 3600 * 1000);
    expect(storage.getString(scope + 0)).toBeDefined();
    expect(frozenWork(scope, 0)).toBeNull();
    expect(storage.getString(scope + 0)).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});
