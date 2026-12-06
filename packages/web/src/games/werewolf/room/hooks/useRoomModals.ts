/**
 * useRoomModals — the Werewolf room's own dialogs around the shared review.
 *
 * Owns: the seat picker through which the host grants seats access to the
 * review （授权玩家查看） and the last-night information dialogs.
 * The review itself — its confirmation, dialog and image share — is
 * the shared `useRoomReview`; identity viewing is the shared
 * `useRoleViewing`; skill preview is screen-local state.
 */

import type {
  WerewolfDaytimeAnnouncement,
  WerewolfPersonalDaytimeView,
} from '@game-judge/game-engine/games/werewolf/public';
import { useCallback, useState } from 'react';

import { showDismissAlert } from '@/utils/alertPresets';

interface UseRoomModalsDeps {
  /** The game the dialogs belong to; a new game closes the grant picker. */
  readonly gameSequence: number;
  /** Get last-night info text */
  readonly getLastNightInfo: () => string;
  /** Grants the seats access to the review; resolves true when committed. */
  readonly grantReviewAccess: (allowedSeats: readonly number[]) => Promise<boolean>;
  /**
   * Fired when the viewer confirms viewing the last-night info in its
   * dialog — the panel flow's first step completes on this confirm,
   * not on merely opening the dialog.
   */
  /** Confirms last night's info under the view key's `actionKey`; the submission reports failures. */
  readonly onLastNightInfoConfirmed: (actionKey: string) => Promise<boolean>;
}

interface RoomModalsState {
  readonly isGrantVisible: boolean;
  readonly openGrant: () => void;
  readonly closeGrant: () => void;
  readonly grantSeatsAccess: (allowedSeats: readonly number[]) => Promise<void>;
  readonly showLastNightInfo: (actionKey: string) => void;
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

  const grantSeatsAccess = useCallback(
    async (allowedSeats: readonly number[]) => {
      const requestedFor = gameSequence;
      const isCommitted = await grantReviewAccess(allowedSeats);
      if (isCommitted) {
        setGrantGameSequence((current) => (current === requestedFor ? null : current));
      }
    },
    [gameSequence, grantReviewAccess],
  );

  // Each of these shows its content at once: the action that opens it declares the question
  // (先问再看), and the surface showing the action has already asked it.
  // 知道了 only acknowledges and closes; the confirmation runs on the view key that opened it (its
  // `actionKey`), which the room's flight draws busy. The submission reports its own failures, so
  // a rejection here is a bug and surfaces as an unhandled rejection (Sentry), never swallowed.
  const showLastNightInfo = useCallback(
    (actionKey: string) => {
      showDismissAlert('昨夜信息', getLastNightInfo(), () => {
        void onLastNightInfoConfirmed(actionKey);
      });
    },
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
    grantSeatsAccess,
    showLastNightInfo,
    showAnnouncement,
    showPersonalView,
  };
}
