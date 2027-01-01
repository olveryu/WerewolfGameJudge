import { ApiError } from '@/platform/http/ApiError';
import { roomScreenLog } from '@/utils/logger';

import { drawingReplayTransport, prepareDrawingArchive } from '../drawingArchive';

const png = new Blob(['final']);
const stroke = {
  id: '1',
  kind: 'brush',
  width: 5,
  color: '#000000',
  points: [{ x: 0, y: 0 }],
} as const;
const options = {
  game: 'drawguess' as const,
  roomCode: 'ABCD',
  submissionId: 'first',
  controlledSeat: null,
  elements: [stroke],
  render: async () => png,
  deadlineAt: null,
  active: () => true,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('does not wait for replay when PNG encoding used the available budget', async () => {
  vi.useFakeTimers();
  const stage = vi.spyOn(drawingReplayTransport, 'stage');
  const warn = vi.spyOn(roomScreenLog, 'warn').mockImplementation(() => undefined);
  const deadlineAt = Date.now() + 4000;
  expect(
    await prepareDrawingArchive({
      ...options,
      deadlineAt,
      render: async () => {
        vi.advanceTimersByTime(1200);
        return png;
      },
    }),
  ).toBe(png);
  expect(stage).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledOnce();
});

it('abandons a slow optional attachment in time for PNG, not a superseded submission', async () => {
  vi.useFakeTimers();
  vi.spyOn(roomScreenLog, 'warn').mockImplementation(() => undefined);
  vi.spyOn(drawingReplayTransport, 'stage').mockImplementation(
    (path, _body, signal) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new ApiError({ kind: 'aborted', path }))),
      ),
  );
  for (const current of [true, false]) {
    const active = vi.fn().mockReturnValueOnce(true).mockReturnValue(current);
    const pending = prepareDrawingArchive({ ...options, active, deadlineAt: Date.now() + 3500 });
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toBe(current ? png : null);
  }
});

it('never submits a truncated or conflicting replay', async () => {
  const stage = vi.spyOn(drawingReplayTransport, 'stage');
  vi.spyOn(roomScreenLog, 'warn').mockImplementation(() => undefined);
  const points = Array.from({ length: 4096 }, () => ({ x: 0.123456789, y: 0.987654321 }));
  const elements = Array.from({ length: 12 }, (_, i) => ({ ...stroke, id: String(i), points }));
  expect(await prepareDrawingArchive({ ...options, elements })).toBe(png);
  expect(stage).not.toHaveBeenCalled();
  const conflict = new ApiError({ kind: 'http', status: 409, path: '/replay', reason: 'conflict' });
  stage.mockRejectedValue(conflict);
  await expect(prepareDrawingArchive(options)).rejects.toBe(conflict);
});
