/**
 * useRoomModals — the Werewolf room's own dialogs around the shared review.
 *
 * Owns: the seat picker through which the host grants seats access to the
 * review （授权查看复盘） and the last-night information dialogs.
 * The review itself — its confirmation, dialog and image share — is
 * the shared `useRoomReview`; identity viewing is the shared
 * `useRoleViewing`; skill preview is screen-local state.
 */

import type {
  WerewolfDaytimeAnnouncement,
  WerewolfPersonalDaytimeView,
} from '@game-judge/game-engine/games/werewolf/public';
import { useCallback, useState } from 'react';

import type { SubmitKey } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { WEREWOLF_ACTION_KEYS } from '@/games/werewolf/room/werewolfActionKeys';
import { showDismissAlert } from '@/utils/alertPresets';

interface UseRoomModalsDeps {
  /** The game the dialogs belong to; a new game closes the grant picker. */
  readonly gameSequence: number;
  /** Get last-night info text */
  readonly getLastNightInfo: () => string;
  /**
   * Grants the seats access to the review under the grant key's `actionKey`; resolves true when
   * committed (the submission reports failures).
   */
  readonly grantReviewAccess: (
    allowedSeats: readonly number[],
    actionKey: string,
  ) => Promise<boolean>;
  /** Confirms last night's info under the view key's `actionKey`; the submission reports failures. */
  readonly onLastNightInfoConfirmed: (actionKey: string) => Promise<boolean>;
}

interface RoomModalsState {
  readonly isGrantVisible: boolean;
  readonly openGrant: () => void;
  readonly closeGrant: () => void;
  /** The grant dialog's confirm key for the picked seats: a room submit key. */
  readonly grantKey: (allowedSeats: readonly number[]) => SubmitKey;
  /** Resolves once its 知道了 has confirmed it (the confirmation settled). */
  readonly showLastNightInfo: (actionKey: string) => Promise<unknown>;
  readonly showAnnouncement: (announcement: WerewolfDaytimeAnnouncement) => void;
  readonly showPersonalView: (view: WerewolfPersonalDaytimeView) => void;
}

export function useRoomModals({
  gameSequence,
  getLastNightInfo,
  grantReviewAccess,
  onLastNightInfoConfirmed,
}: UseRoomModalsDeps): RoomModalsState {
  // The picker belongs to the game it opened in; the sequence only grows,
  // so a new game hides it without a reset.
  const [grantGameSequence, setGrantGameSequence] = useState<number | null>(null);
  const isGrantVisible = grantGameSequence === gameSequence;

  const openGrant = useCallback(() => setGrantGameSequence(gameSequence), [gameSequence]);
  const closeGrant = useCallback(() => setGrantGameSequence(null), []);

  const grantKey = useCallback(
    (allowedSeats: readonly number[]) =>
      commandSubmitKey(WEREWOLF_ACTION_KEYS.reviewShare, '授权查看复盘', async (actionKey) => {
        const requestedFor = gameSequence;
        const isCommitted = await grantReviewAccess(allowedSeats, actionKey);
        if (isCommitted) {
          setGrantGameSequence((current) => (current === requestedFor ? null : current));
        }
      }),
    [gameSequence, grantReviewAccess],
  );

  // Each of these shows its content at once: the action that opens it declares the question
  // (先问再看), and the surface showing the action has already asked it.
  // 知道了 only acknowledges and closes; the confirmation runs on the view key that opened it (its
  // `actionKey`), which the room's flight draws busy. The submission reports its own failures, so
  // a rejection here is a bug and surfaces as an unhandled rejection (Sentry), never swallowed.
  const showLastNightInfo = useCallback(
    (actionKey: string) =>
      new Promise<unknown>((resolve) => {
        showDismissAlert('昨夜信息', getLastNightInfo(), () => {
          resolve(onLastNightInfoConfirmed(actionKey));
        });
      }),
    [getLastNightInfo, onLastNightInfoConfirmed],
  );

  const showAnnouncement = useCallback((announcement: WerewolfDaytimeAnnouncement) => {
    showDismissAlert(announcement.title, announcement.message);
  }, []);

  const showPersonalView = useCallback((view: WerewolfPersonalDaytimeView) => {
    showDismissAlert(view.title, view.text);
  }, []);

  return {
    isGrantVisible,
    openGrant,
    closeGrant,
    grantKey,
    showLastNightInfo,
    showAnnouncement,
    showPersonalView,
  };
}
