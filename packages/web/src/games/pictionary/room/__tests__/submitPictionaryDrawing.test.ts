import {
  PICTIONARY_DRAWING_HEIGHT,
  PICTIONARY_DRAWING_WIDTH,
  pictionaryEngine,
  type PictionaryPublicCommand,
  type PictionaryState,
  REASON_PICTIONARY_UPLOAD_EXPIRED,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import { EMPTY_DRAWING_DRAFT } from '@/features/drawing/model/drawing';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import * as renderer from '@/games/pictionary/services/renderPictionaryDrawing';
import { ApiError } from '@/platform/http/ApiError';
import { apiClient } from '@/platform/http/client';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { drivePictionaryTestCommand, playPictionaryTestRound } from '@/test-utils/pictionaryState';
import * as alertPresets from '@/utils/alertPresets';
import { roomScreenLog } from '@/utils/logger';

import { submitPictionaryDrawing } from '../submitPictionaryDrawing';

afterEach(() => {
  vi.restoreAllMocks();
});

function setup() {
  vi.spyOn(Date, 'now').mockReturnValue(20000);
  const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'collecting' } });
  const reserved = drivePictionaryTestCommand(
    state,
    { type: 'pictionary.drawing.reserve' },
    0,
    20000,
  );
  const snapshot = createRoomSnapshot(reserved, 2);
  const session = createFakeRoomLink<PictionaryState, PictionaryPublicCommand>(
    readyLinkSnapshot(
      testIdentity('pictionary', { hostUserId: state.hostUserId, roomCode: state.roomCode }),
      snapshot,
    ),
  );
  vi.spyOn(renderer, 'renderPictionaryDrawing').mockResolvedValue(new Blob(['drawing']));
  return {
    snapshot,
    session,
    uploadReplay: vi.spyOn(apiClient, 'json').mockResolvedValue({ success: true }),
    upload: vi.spyOn(pictionaryMediaTransport, 'uploadDrawing'),
    warn: vi.spyOn(roomScreenLog, 'warn').mockImplementation(() => undefined),
    notice: vi.spyOn(alertPresets, 'showNoticeToast').mockImplementation(() => undefined),
    submit: (receipt = reserved) =>
      submitPictionaryDrawing(
        async (_label, _command, options) => {
          options.onCommitted?.(receipt);
          return true;
        },
        session,
        state,
        0,
        null,
        {
          ...EMPTY_DRAWING_DRAFT,
          elements: [
            { id: 'brush', kind: 'brush', color: '#112233', width: 5, points: [{ x: 0, y: 1 }] },
          ],
        },
      ),
  };
}

it.each(['receipt', 'render', 'replay'])(
  'does not borrow a replacement reservation during %s',
  async (boundary) => {
    const { snapshot, session, uploadReplay, upload, submit } = setup();
    const newer = drivePictionaryTestCommand(
      snapshot.state,
      { type: 'pictionary.drawing.reserve' },
      0,
      20001,
    );
    const replace = () => session.publishRoom(createRoomSnapshot(newer, 3));
    if (boundary === 'receipt') replace();
    if (boundary === 'render')
      vi.mocked(renderer.renderPictionaryDrawing).mockImplementationOnce(async () => {
        replace();
        return new Blob(['old']);
      });
    if (boundary === 'replay')
      uploadReplay.mockImplementationOnce(async () => {
        replace();
      });
    await expect(submit()).resolves.toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(
      uploadReplay.mock.calls.map(([request]) =>
        decodeURIComponent(request.path.split('/').at(-2)!),
      ),
    ).toEqual(boundary === 'replay' ? [snapshot.state.reservations[0]!.submissionId] : []);
    const submissionId = newer.reservations[0]!.submissionId;
    const decision = pictionaryEngine.decide(
      newer,
      {
        type: 'pictionary.drawing.commit',
        submissionId,
        media: {
          objectKey: `pictionary/test/${submissionId}.png`,
          contentType: 'image/png',
          width: PICTIONARY_DRAWING_WIDTH,
          height: PICTIONARY_DRAWING_HEIGHT,
          byteLength: 100,
          sha256: 'hash',
          replay: null,
        },
      },
      {
        actor: { kind: 'system', effectId: 'new' },
        controlledSeat: null,
        nowMs: 20002,
        commandId: 'new',
        randomSeed: 'new',
      },
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    const committed = createRoomSnapshot(decision.events.reduce(pictionaryEngine.evolve, newer), 4);
    upload.mockImplementation(async () => {
      session.publishRoom(committed);
      return {
        kind: 'committed',
        commandId: 'new',
        snapshot: committed,
        outcome: { kind: 'success' },
      };
    });
    await expect(submit(newer)).resolves.toBe(true);
    expect(uploadReplay.mock.calls.at(-1)?.[0].path).toContain(
      encodeURIComponent(newer.reservations[0]!.submissionId),
    );
    expect(upload.mock.calls[0]?.[1]).toBe(newer.reservations[0]!.submissionId);
  },
);

it.each(['rejected', 'domainRejected'] as const)(
  'reports a %s PNG receipt once with the server reason and its player message',
  async (kind) => {
    const { snapshot, upload, warn, notice, submit } = setup();
    const commandId = 'pictionary-media-commit:submission';
    const reason = REASON_PICTIONARY_UPLOAD_EXPIRED;
    upload.mockResolvedValue(
      kind === 'rejected'
        ? { kind, commandId, reason }
        : { kind: 'committed', commandId, snapshot, outcome: { kind, reason } },
    );

    await expect(submit()).resolves.toBe(false);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({ commandId, reason }),
    );
    expect(notice).toHaveBeenCalledExactlyOnceWith('提交画作失败', '画作上传时间已结束');
  },
);

it('continues after replay failure and leaves the original PNG error to submitSequence', async () => {
  const { uploadReplay, upload, warn, notice, submit } = setup();
  const replayError = new ApiError({ kind: 'timeout', path: '/replay' });
  const pngError = new Error('offline');
  uploadReplay.mockRejectedValue(replayError);
  upload.mockRejectedValue(pngError);

  await expect(submit()).rejects.toBe(pngError);
  expect(warn).toHaveBeenCalledExactlyOnceWith(
    expect.any(String),
    expect.objectContaining({ reason: 'timeout' }),
  );
  expect(notice).not.toHaveBeenCalled();
});
