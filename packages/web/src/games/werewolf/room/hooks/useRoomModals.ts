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
  readonly getLastNightInfo: () => Parameters<typeof showDismissAlert>[1];
  /**
   * Grants the seats access to the review under the grant key's `actionKey`; resolves true when
   * committed (the submission reports failures).
   */
  readonly grantReviewAccess: (
    allowedSeats: readonly number[],
    actionKey: string,
  ) => Promise<boolean>;
}

interface RoomModalsState {
  readonly isLookupVisible: boolean;
  readonly openLookup: () => void;
  readonly closeLookup: () => void;
  readonly isGrantVisible: boolean;
  readonly openGrant: () => void;
  readonly closeGrant: () => void;
  /** The grant dialog's confirm key for the picked seats: a room submit key. */
  readonly grantKey: (allowedSeats: readonly number[]) => SubmitKey;
  /** Shows last night's info; its 知道了 only closes it (the info is already confirmed). */
  readonly showLastNightInfo: () => void;
  /**
   * The unconfirmed view key's question (`SubmitKey.ask`): shows last night's info, and its 知道了
   * runs the key's confirmation (`run`). Nothing is in flight while the info is read.
   */
  readonly askLastNightInfo: (run: () => void) => void;
  readonly showAnnouncement: (announcement: WerewolfDaytimeAnnouncement) => void;
  readonly showPersonalView: (view: WerewolfPersonalDaytimeView) => void;
}

export function useRoomModals({
  gameSequence,
  getLastNightInfo,
  grantReviewAccess,
}: UseRoomModalsDeps): RoomModalsState {
  // The picker belongs to the game it opened in; the sequence only grows,
  // so a new game hides it without a reset.
  const [grantGameSequence, setGrantGameSequence] = useState<number | null>(null);
  const isGrantVisible = grantGameSequence === gameSequence;
  const [lookupGameSequence, setLookupGameSequence] = useState<number | null>(null);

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
  const showLastNightInfo = useCallback(() => {
    showDismissAlert('昨夜信息', getLastNightInfo());
  }, [getLastNightInfo]);
  const askLastNightInfo = useCallback(
    (run: () => void) => {
      showDismissAlert('昨夜信息', getLastNightInfo(), run);
    },
    [getLastNightInfo],
  );

  const showAnnouncement = useCallback((announcement: WerewolfDaytimeAnnouncement) => {
    showDismissAlert(announcement.title, { summary: announcement.message, drawing: 'book' });
  }, []);

  const showPersonalView = useCallback((view: WerewolfPersonalDaytimeView) => {
    showDismissAlert(view.title, { summary: view.text, drawing: 'eye' });
  }, []);

  return {
    isLookupVisible: lookupGameSequence === gameSequence,
    openLookup: () => setLookupGameSequence(gameSequence),
    closeLookup: () => setLookupGameSequence(null),
    isGrantVisible,
    openGrant,
    closeGrant,
    grantKey,
    showLastNightInfo,
    askLastNightInfo,
    showAnnouncement,
    showPersonalView,
  };
}
