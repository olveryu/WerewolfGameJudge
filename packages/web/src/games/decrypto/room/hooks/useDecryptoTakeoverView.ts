import type { DecryptoGame, DecryptoView } from '@game-judge/game-engine/games/decrypto/public';
import { useEffect, useState } from 'react';

import { readDecryptoTakeoverView } from '@/games/decrypto/services/decryptoTakeoverView';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

/**
 * Keeps bot-private information bound to the exact seat and authoritative state revision.
 *
 * While a newer revision is being read, the last view of the same seat stays on screen (marked
 * loading) only during a step that needs the seat's private words and only while the public state
 * is still at that round and step, so a half-written answer survives someone else's submission
 * without an older step covering a newer one. Public steps (reveal, results, judging) always show
 * the current public state, so a slow or failed read never holds the host's keys.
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
  const stale = isControlling && result?.seatKey === seatKey ? result.state : null;
  const view = fresh ?? (stale !== null && isSameStep(stale, state) ? stale : null);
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

/** Steps whose work needs the controlled seat's private words. */
const PRIVATE_STEPS: ReadonlySet<DecryptoGame['step']> = new Set([
  'encrypt',
  'guess',
  'tiebreakSubmit',
]);

/** Whether an older view may stand in: same round and same private step as the public state. */
function isSameStep(left: DecryptoView, right: DecryptoView): boolean {
  if (left.phase.kind !== 'playing' || right.phase.kind !== 'playing') return false;
  return (
    PRIVATE_STEPS.has(right.phase.game.step) &&
    left.phase.game.round === right.phase.game.round &&
    left.phase.game.step === right.phase.game.step
  );
}
