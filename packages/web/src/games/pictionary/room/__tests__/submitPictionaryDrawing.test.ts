import {
  type PictionaryPublicCommand,
  type PictionaryState,
  REASON_PICTIONARY_UPLOAD_EXPIRED,
} from '@game-judge/game-engine/games/pictionary/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import { EMPTY_DRAWING_DRAFT } from '@/features/drawing/model/drawing';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import * as replay from '@/games/pictionary/services/pictionaryReplayTransport';
import * as renderer from '@/games/pictionary/services/renderPictionaryDrawing';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { drivePictionaryTestCommand, playPictionaryTestRound } from '@/test-utils/pictionaryState';
import * as alertPresets from '@/utils/alertPresets';
import { roomScreenLog } from '@/utils/logger';

import { submitPictionaryDrawing } from '../submitPictionaryDrawing';

afterEach(() => {
  vi.restoreAllMocks();
});

function setup() {
  const state = playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } });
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
    uploadReplay: vi.spyOn(replay, 'uploadPictionaryReplay').mockResolvedValue(undefined),
    upload: vi.spyOn(pictionaryMediaTransport, 'uploadDrawing'),
    warn: vi.spyOn(roomScreenLog, 'warn').mockImplementation(() => undefined),
    notice: vi.spyOn(alertPresets, 'showNoticeToast').mockImplementation(() => undefined),
    submit: () =>
      submitPictionaryDrawing(async () => true, session, state, 0, null, EMPTY_DRAWING_DRAFT),
  };
}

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
  const replayError = new Error('replay too large');
  const pngError = new Error('offline');
  uploadReplay.mockRejectedValue(replayError);
  upload.mockRejectedValue(pngError);

  await expect(submit()).rejects.toBe(pngError);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.any(Object), replayError);
  expect(notice).not.toHaveBeenCalled();
});
