import type { DecryptoView } from '@game-judge/game-engine/games/decrypto/public';
import { useEffect, useState } from 'react';

import { readDecryptoTakeoverView } from '@/games/decrypto/services/decryptoTakeoverView';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

/**
 * Keeps bot-private information bound to the exact seat and authoritative state revision.
 *
 * While a newer revision is being read, the last view of the same seat in the same game stays on
 * screen (marked loading) so a half-written answer is not wiped by someone else's submission;
 * only a seat that has never been read shows the loading status instead of the work surface.
 */
export function useDecryptoTakeoverView({
  state,
  revision,
  roomCode,
  controlledSeat,
}: {
  readonly state: DecryptoView;
  readonly revision: number;
  readonly roomCode: string;
  readonly controlledSeat: number | null;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    seatKey: string;
    state: DecryptoView;
  } | null>(null);
  const [failedRequest, setFailedRequest] = useState<string | null>(null);
  const isPlaying = state.phase.kind === 'playing';
  const { gameSequence, phaseRevision } = state;
  const seatKey = `${roomCode}:${gameSequence}:${controlledSeat}`;
  const key = `${seatKey}:${revision}:${attempt}`;
  useEffect(() => {
    if (controlledSeat === null || !isPlaying) return;
    const controller = new AbortController();
    void readDecryptoTakeoverView(roomCode, controlledSeat, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        if (response.seat !== controlledSeat || response.state.gameSequence !== gameSequence) {
          throw new Error('[FAIL-FAST] Decrypto takeover view does not match the room');
        }
        setResult({ key, seatKey, state: response.state });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setFailedRequest(key);
        handleError(error, {
          label: '读取接管席位的游戏信息',
          logger: roomScreenLog,
          feedback: 'toast',
        });
      });
    return () => controller.abort();
  }, [controlledSeat, gameSequence, isPlaying, key, roomCode, seatKey]);
  const isControlling = isPlaying && controlledSeat !== null;
  const fresh =
    isControlling && result?.key === key && result.state.phaseRevision === phaseRevision
      ? result.state
      : null;
  const view = fresh ?? (isControlling && result?.seatKey === seatKey ? result.state : null);
  return {
    view,
    /** A newer revision is still being read; submissions wait for it. */
    isLoading: isControlling && fresh === null,
    /** No view of this seat has been read yet, so its private work cannot be shown. */
    isMissing: isControlling && view === null,
    hasError: failedRequest === key,
    retry: () => setAttempt((current) => current + 1),
  };
}
