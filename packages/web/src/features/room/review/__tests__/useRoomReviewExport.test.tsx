/**
 * useRoomReviewExport: the one export flow. Capture runs only on the
 * hidden stage, once per page and scope; a share run reports honest
 * phases; cancelling detaches the UI only; outcomes and failures give the
 * documented feedback.
 */

import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { toast } from '@/components/AppToaster';
import {
  captureElementPngBase64,
  captureElementSegmentedPngBase64,
} from '@/features/room/services/captureElementPng';
import {
  previewUploadedImages,
  shareImagesBase64,
  uploadShareImages,
} from '@/features/room/services/shareImage';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { isMiniProgram } from '@/utils/miniProgram';

import { RoomReviewExportStage } from '../components/RoomReviewExportStage';
import { createReviewAssetStore, ReviewAssetStoreContext } from '../reviewAssetStore';
import type { RoomReviewDocument } from '../types';
import { type RoomReviewExport, useRoomReviewExport } from '../useRoomReviewExport';
import { imageBlock, page, reviewDocument, twoPageDocument } from './reviewFixtures';

vi.mock('@/features/room/services/captureElementPng', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/room/services/captureElementPng')>()),
  captureElementPngBase64: vi.fn(),
  captureElementSegmentedPngBase64: vi.fn(),
}));
vi.mock('@/features/room/services/shareImage', () => ({
  shareImagesBase64: vi.fn(),
  uploadShareImages: vi.fn(),
  previewUploadedImages: vi.fn(),
}));
vi.mock('@/utils/miniProgram', () => ({ isMiniProgram: vi.fn(() => false) }));
vi.mock('@/components/AppToaster', () => ({ toast: { success: vi.fn() } }));
vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

const mockCapture = vi.mocked(captureElementPngBase64);
const mockSegmentedCapture = vi.mocked(captureElementSegmentedPngBase64);
const mockShare = vi.mocked(shareImagesBase64);
const mockUpload = vi.mocked(uploadShareImages);
const mockPreview = vi.mocked(previewUploadedImages);
const mockIsMiniProgram = vi.mocked(isMiniProgram);
const mockHandleError = vi.mocked(handleError);

let latest: RoomReviewExport | null = null;

function current(): RoomReviewExport {
  if (latest === null) throw new Error('harness not rendered');
  return latest;
}

function capture(exporter: RoomReviewExport) {
  latest = exporter;
}

function Harness({
  document,
  onRender = capture,
}: {
  readonly document: RoomReviewDocument | null;
  readonly onRender?: (exporter: RoomReviewExport) => void;
}) {
  const exporter = useRoomReviewExport({
    roomId: 'room-1',
    userId: 'user-1',
    shareTitle: '房间 1234 战报',
    document,
  });
  onRender(exporter);
  const [store] = useState(createReviewAssetStore);
  return (
    <ReviewAssetStoreContext.Provider value={store}>
      {exporter.stageRequest !== null && (
        <RoomReviewExportStage
          key={exporter.stageRequest.id}
          request={exporter.stageRequest}
          width={exporter.pageWidth}
        />
      )}
    </ReviewAssetStoreContext.Provider>
  );
}

/**
 * Gives each mounted stage page its laid-out height: the stage measures pages with
 * getBoundingClientRect, which jsdom leaves at zero.
 */
async function layOut(heights: Readonly<Record<string, number>>) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains('gallery-relay-entry')) {
      if (!this.parentElement) throw new Error('Detached relay entry');
      const index = Array.from(this.parentElement.querySelectorAll('.gallery-relay-entry')).indexOf(
        this,
      );
      return new DOMRect(0, index * 2600, 440, 2588);
    }
    if (this.classList.contains('review-print-sheet')) {
      const height = Array.from(this.children).reduce(
        (sum, child) => sum + child.getBoundingClientRect().height,
        0,
      );
      return new DOMRect(0, 0, 440, height);
    }
    const pageKey = Object.keys(heights).find(
      (key) => this.dataset.testid === TESTIDS.roomReviewStagePage(key),
    );
    return new DOMRect(0, 0, 440, pageKey === undefined ? 0 : heights[pageKey]);
  });
  for (const pageKey of Object.keys(heights)) {
    await screen.findByTestId(TESTIDS.roomReviewStagePage(pageKey));
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function startShare(pageIndexes: readonly number[]): Promise<void> {
  let run: Promise<void> = Promise.resolve();
  act(() => {
    run = current().share(pageIndexes);
  });
  return run;
}

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  latest = null;
  mockIsMiniProgram.mockReturnValue(false);
});

describe('useRoomReviewExport share runs', () => {
  it.each(['journal', undefined] as const)(
    'waits for artwork and public avatar before capture (%s)',
    async (presentation) => {
      const portrait = 'https://example.test/avatar.png';
      const document = reviewDocument({
        presentation,
        pages: [
          page('only', null, [
            {
              kind: 'hero',
              headline: [{ kind: 'text', text: '好人获胜' }],
              tone: 'good',
              stamps: [],
              byline: null,
            },
            {
              kind: 'roster',
              columns: 1,
              rows: [
                {
                  seat: 0,
                  seatTone: 'good',
                  avatar: { seed: 'p0', url: portrait },
                  name: '小明',
                  role: '村民',
                  status: '好人',
                  statusTone: 'good',
                  isOut: false,
                },
              ],
            },
          ]),
        ],
      });
      const avatar = deferred<void>();
      const decode = vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (
        this: HTMLImageElement,
      ) {
        return this.src === portrait ? avatar.promise : Promise.resolve();
      });
      mockCapture.mockResolvedValueOnce('poster');
      mockShare.mockResolvedValue('downloaded');
      render(<Harness document={document} />);
      const run = startShare([0]);
      await layOut({ only: 600 });
      await waitFor(() => expect(decode).toHaveBeenCalledTimes(presentation ? 2 : 1));
      expect(mockCapture).not.toHaveBeenCalled();
      await act(async () => {
        avatar.resolve();
        await run;
      });
      expect(mockCapture).toHaveBeenCalledTimes(1);
      expect(mockShare).toHaveBeenCalledWith(
        [{ base64: 'poster', filename: 'room-1234-1.png' }],
        '房间 1234 战报',
      );
    },
  );

  it('keeps whole pages in order when they exceed the cap by one pixel', async () => {
    mockCapture.mockResolvedValueOnce('png-1').mockResolvedValueOnce('png-2');
    mockShare.mockResolvedValue('downloaded');
    render(<Harness document={twoPageDocument()} />);

    const run = startShare([0, 1]);
    expect(current().run).toEqual({ phase: 'preparing' });
    expect(current().isSharing).toBe(true);
    await layOut({ 'album-1': 4096, 'album-2': 4097 });
    await act(async () => {
      await run;
    });

    expect(mockCapture).toHaveBeenCalledTimes(2);
    expect(mockShare).toHaveBeenCalledWith(
      [
        { base64: 'png-1', filename: 'room-1234-1-all1.png' },
        { base64: 'png-2', filename: 'room-1234-1-all2.png' },
      ],
      '房间 1234 战报',
    );
    expect(toast.success).toHaveBeenCalledWith('已发起下载');
    expect(current().run).toBeNull();
    expect(current().isSharing).toBe(false);
    expect(screen.queryByTestId(TESTIDS.roomReviewStagePage('album-1'))).toBeNull();
  });

  it('only encodes a requested subset and reuses it on the next press', async () => {
    mockCapture.mockResolvedValueOnce('whole').mockResolvedValueOnce('png-2');
    mockShare.mockResolvedValue('handedOff');
    render(<Harness document={twoPageDocument()} />);
    const first = startShare([0, 1]);
    await layOut({ 'album-1': 4096, 'album-2': 4096 });
    await act(async () => {
      await first;
    });

    expect(mockShare).toHaveBeenCalledWith(
      [{ base64: 'whole', filename: 'room-1234-1.png' }],
      '房间 1234 战报',
    );
    expect(mockCapture).toHaveBeenCalledTimes(1);
    expect(current().readiness([1])).toEqual({ kind: 'idle' });
    act(() => current().prepare([1]));
    await layOut({ 'album-2': 4096 });
    await waitFor(() => expect(current().readiness([1]).kind).toBe('ready'));
    expect(mockCapture.mock.calls[1]?.[0].textContent).toContain('2/2');
    await act(async () => {
      await current().share([1]);
    });
    expect(mockCapture).toHaveBeenCalledTimes(2);
    expect(mockShare).toHaveBeenLastCalledWith(
      [{ base64: 'png-2', filename: 'room-1234-1-p2.png' }],
      '房间 1234 战报',
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('cancels the hand-off but reuses the completed capture for a new press', async () => {
    const image = deferred<string>();
    mockCapture.mockReturnValueOnce(image.promise);
    mockShare.mockResolvedValue('handedOff');
    render(<Harness document={reviewDocument()} />);
    const run = startShare([0]);
    await layOut({ only: 600 });
    await waitFor(() => expect(mockCapture).toHaveBeenCalledTimes(1));
    act(() => current().cancel());
    await act(async () => {
      image.resolve('ready');
      await run;
    });
    expect(mockShare).not.toHaveBeenCalled();
    const retry = startShare([0]);
    expect(mockShare).toHaveBeenCalledTimes(1);
    await act(async () => {
      await retry;
    });
    expect(mockCapture).toHaveBeenCalledTimes(1);
  });

  it('starts a new cache scope when the document content changes', async () => {
    mockCapture.mockResolvedValue('png');
    mockShare.mockResolvedValue('handedOff');
    const view = render(<Harness document={reviewDocument()} />);
    const first = startShare([0]);
    await layOut({ only: 800 });
    await act(async () => {
      await first;
    });

    view.rerender(<Harness document={reviewDocument({ footer: '新的页脚' })} />);
    expect(current().readiness([0]).kind).toBe('idle');
    view.rerender(<Harness document={reviewDocument()} />);
    expect(current().readiness([0]).kind).toBe('idle');
    const second = startShare([0]);
    await layOut({ only: 800 });
    await act(async () => {
      await second;
    });
    expect(mockCapture).toHaveBeenCalledTimes(2);
  });

  it('fails fast on a second run while one is active', async () => {
    mockCapture.mockResolvedValue('png');
    mockShare.mockResolvedValue('handedOff');
    render(<Harness document={reviewDocument()} />);
    const run = startShare([0]);
    await expect(current().share([0])).rejects.toThrow(
      '[FAIL-FAST] A review share is already running',
    );
    await layOut({ only: 800 });
    await act(async () => {
      await run;
    });
  });

  it('fails fast without a document this viewer may share', () => {
    render(<Harness document={null} />);
    expect(() => current().readiness([0])).toThrow(
      '[FAIL-FAST] Review export used without a document this viewer may share',
    );
  });
});

describe('useRoomReviewExport mini program', () => {
  it('uploads complete works instead of an oversized combined PNG', async () => {
    mockIsMiniProgram.mockReturnValue(true);
    mockSegmentedCapture
      .mockResolvedValueOnce('A'.repeat(4 * 1024 * 1024 + 4))
      .mockResolvedValueOnce('one')
      .mockResolvedValueOnce('two');
    mockUpload.mockResolvedValue(['first', 'second']);
    mockPreview.mockResolvedValue('previewed');
    render(<Harness document={twoPageDocument()} />);
    const run = startShare([0, 1]);
    await layOut({ 'album-1': 500, 'album-2': 600 });
    await act(async () => {
      await run;
    });
    expect(mockUpload).toHaveBeenCalledWith([
      { base64: 'one', filename: 'room-1234-1-all1.png' },
      { base64: 'two', filename: 'room-1234-1-all2.png' },
    ]);
  });

  it('captures band by band, uploads, then opens the preview album', async () => {
    mockIsMiniProgram.mockReturnValue(true);
    const capture = deferred<string>();
    mockSegmentedCapture.mockImplementation(async (_element, onProgress) => {
      onProgress(0, 2);
      onProgress(1, 2);
      return capture.promise;
    });
    const upload = deferred<string[]>();
    mockUpload.mockReturnValue(upload.promise);
    mockPreview.mockResolvedValue('previewed');
    render(<Harness document={reviewDocument()} />);

    const run = startShare([0]);
    await layOut({ only: 1500 });
    await waitFor(() => expect(current().run).toEqual({ phase: 'capturing', done: 1, total: 2 }));

    await act(async () => {
      capture.resolve('png-seg');
    });
    await waitFor(() => expect(current().run).toEqual({ phase: 'uploading' }));
    expect(mockUpload).toHaveBeenCalledWith([{ base64: 'png-seg', filename: 'room-1234-1.png' }]);

    await act(async () => {
      upload.resolve(['https://share/1.png']);
      await run;
    });
    expect(mockPreview).toHaveBeenCalledWith(['https://share/1.png']);
    expect(mockShare).not.toHaveBeenCalled();
    expect(current().run).toBeNull();
  });

  it('detaches on cancel during upload: the upload completes, the preview never opens', async () => {
    mockIsMiniProgram.mockReturnValue(true);
    mockSegmentedCapture.mockResolvedValue('png-seg');
    const upload = deferred<string[]>();
    mockUpload.mockReturnValue(upload.promise);
    render(<Harness document={reviewDocument()} />);

    const run = startShare([0]);
    await layOut({ only: 900 });
    await waitFor(() => expect(current().run).toEqual({ phase: 'uploading' }));
    act(() => current().cancel());
    expect(current().run).toBeNull();
    expect(current().isSharing).toBe(false);

    await act(async () => {
      upload.resolve(['https://share/1.png']);
      await run;
    });
    expect(mockPreview).not.toHaveBeenCalled();
    expect(mockHandleError).not.toHaveBeenCalled();
  });
});

describe('useRoomReviewExport background capture', () => {
  it('prepares pages without handing them off and reports readiness', async () => {
    mockCapture.mockResolvedValue('png');
    render(<Harness document={twoPageDocument()} />);
    expect(current().readiness([0, 1])).toEqual({ kind: 'idle' });

    act(() => current().prepare([0, 1]));
    expect(current().readiness([0, 1])).toEqual({ kind: 'capturing', progress: null });
    await layOut({ 'album-1': 600, 'album-2': 700 });

    await waitFor(() =>
      expect(current().readiness([0, 1])).toEqual({
        kind: 'ready',
        images: [{ base64: 'png', filename: 'room-1234-1.png' }],
      }),
    );
    expect(mockShare).not.toHaveBeenCalled();
    expect(current().run).toBeNull();
  });

  it('marks a failed background capture so only a share run retries it', async () => {
    mockCapture.mockRejectedValueOnce(new Error('canvas tainted'));
    render(<Harness document={reviewDocument()} />);
    act(() => current().prepare([0]));
    await layOut({ only: 600 });
    await waitFor(() => expect(current().readiness([0])).toEqual({ kind: 'failed' }));
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ feedback: false }),
    );

    act(() => current().prepare([0]));
    expect(screen.queryByTestId(TESTIDS.roomReviewStagePage('only'))).toBeNull();
  });
});

describe('useRoomReviewExport failures', () => {
  it('reports a capture failure as a toast and ends the run', async () => {
    mockCapture.mockRejectedValue(new Error('html2canvas failed'));
    render(<Harness document={reviewDocument()} />);
    const run = startShare([0]);
    await layOut({ only: 600 });
    await act(async () => {
      await run;
    });
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'html2canvas failed' }),
      expect.objectContaining({ feedback: 'toast', alertMessage: '无法生成战报截图，请重试' }),
    );
    expect(mockShare).not.toHaveBeenCalled();
    expect(current().run).toBeNull();
  });

  it('reflows a long story across reading boundaries without losing or repeating a leg', async () => {
    const relay = {
      key: 'book',
      unit: '篇',
      gameType: 'storyrelay',
      title: '故事',
      eyebrow: '第一篇',
    } as const;
    const blocks = [1, 2, 3, 4].map((step) => ({
      kind: 'paragraph' as const,
      caption: null,
      isMissing: false,
      text: `段落${step}`,
      relay: {
        step,
        stepTotal: 4,
        author: '小明',
        avatarSeed: 'player',
        form: 'passage' as const,
        label: '续写',
      },
    }));
    const document = reviewDocument({
      pages: [
        { ...page('book', '上篇', blocks.slice(0, 2)), relay },
        { ...page('part', '下篇', blocks.slice(2)), relay },
      ],
    });
    mockCapture.mockResolvedValueOnce('front').mockResolvedValueOnce('back');
    mockShare.mockResolvedValue('downloaded');
    render(<Harness document={document} />);
    const run = startShare([0, 1]);
    await layOut({ book: 10600, 'book:sheet-1': 8000, 'book:sheet-2': 2800 });
    await screen.findByTestId(TESTIDS.roomReviewStagePage('book:sheet-2'));
    await act(async () => {
      await run;
    });
    expect(mockCapture.mock.calls.map(([node]) => node.textContent?.match(/段落\d/g))).toEqual([
      ['段落1', '段落2', '段落3'],
      ['段落4'],
    ]);
    expect(mockShare).toHaveBeenCalledWith(
      [
        { base64: 'front', filename: 'room-1234-1-all1.png' },
        { base64: 'back', filename: 'room-1234-1-all2.png' },
      ],
      '房间 1234 战报',
    );
  });

  it('keeps registration in record layout when it starts a new sheet after the night', async () => {
    mockCapture.mockResolvedValue('png');
    mockShare.mockResolvedValue('downloaded');
    const step = (title: string) => ({ title, tone: 'neutral' as const, lines: [] });
    render(
      <Harness
        document={reviewDocument({
          nightReport: { room: '1234', table: '第一夜' },
          pages: [
            page('only', null, [
              { kind: 'section', title: '第一夜' },
              { kind: 'timeline', layout: 'action', steps: [step('天亮')] },
              { kind: 'section', title: '警长竞选' },
              { kind: 'timeline', layout: 'record', steps: [step('报名上警')] },
            ]),
          ],
        })}
      />,
    );
    const run = startShare([0]);
    await layOut({ only: 9000, 'only:sheet-1': 6000, 'only:sheet-2': 3000 });
    await act(async () => {
      await run;
    });
    expect(
      mockCapture.mock.calls.map(([element]) =>
        Array.from(element.querySelectorAll('.review-timeline'), (list) => [
          list.getAttribute('data-layout'),
          list.textContent,
        ]),
      ),
    ).toEqual([[['action', '天亮']], [['record', '报名上警']]]);
  });

  it('keeps complete records in order when a history alone exceeds one sheet', async () => {
    mockCapture.mockResolvedValueOnce('first').mockResolvedValueOnce('second');
    mockShare.mockResolvedValue('downloaded');
    const steps = ['第一轮', '第二轮', '第三轮'].map((title) => ({
      title,
      tone: 'neutral' as const,
      lines: [],
    }));
    render(
      <Harness
        document={reviewDocument({
          pages: [page('only', null, [{ kind: 'timeline', layout: 'record', steps }])],
        })}
      />,
    );
    const run = startShare([0]);
    await layOut({ only: 9000, 'only:sheet-1': 6000, 'only:sheet-2': 3000 });
    await screen.findByTestId(TESTIDS.roomReviewStagePage('only:sheet-2'));
    await act(async () => {
      await run;
    });
    expect(mockCapture.mock.calls.map(([element]) => element.textContent?.match(/第.轮/g))).toEqual(
      [['第一轮', '第二轮'], ['第三轮']],
    );
    for (const [element] of mockCapture.mock.calls) {
      expect(element.querySelector('.review-timeline')).toHaveAttribute('data-layout', 'record');
    }
    expect(mockShare).toHaveBeenCalledWith(
      [
        { base64: 'first', filename: 'room-1234-1-all1.png' },
        { base64: 'second', filename: 'room-1234-1-all2.png' },
      ],
      '房间 1234 战报',
    );
  });

  it('refuses a page taller than the cap instead of slicing it', async () => {
    render(
      <Harness document={reviewDocument({ pages: [page('only', null, [{ kind: 'divider' }])] })} />,
    );
    const run = startShare([0]);
    await layOut({ only: 9000 });
    await act(async () => {
      await run;
    });
    expect(mockCapture).not.toHaveBeenCalled();
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '[FAIL-FAST] Review page only is 9000px tall; pages are capped at 8192px',
      }),
      expect.objectContaining({ feedback: 'toast' }),
    );
  });

  it('waits for a failed drawing instead of capturing a hole', async () => {
    const document = reviewDocument({
      pages: [page('only', null, [imageBlock('a1', async () => Promise.reject(new Error('404')))])],
    });
    render(<Harness document={document} />);
    const run = startShare([0]);
    // The failure travels through renders (asset store → image block → stage
    // gate); waitFor flushes React work between polls, a single act would not.
    await waitFor(() => expect(mockHandleError).toHaveBeenCalled());
    await act(async () => {
      await run;
    });
    expect(mockCapture).not.toHaveBeenCalled();
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'ReviewImageFailedError' }),
      expect.objectContaining({
        feedback: 'toast',
        alertMessage: '有图片加载失败，请在复盘中点击图片重试',
      }),
    );
  });

  it('reports a failed hand-off as a share failure', async () => {
    mockCapture.mockResolvedValue('png');
    mockShare.mockRejectedValue(new Error('share sheet crashed'));
    render(<Harness document={reviewDocument()} />);
    const run = startShare([0]);
    await layOut({ only: 600 });
    await act(async () => {
      await run;
    });
    expect(mockHandleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'share sheet crashed' }),
      expect.objectContaining({ label: '分享', alertMessage: '无法分享图片，请稍后重试' }),
    );
    expect(current().isSharing).toBe(false);
  });
});
