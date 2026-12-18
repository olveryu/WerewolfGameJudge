/** Auto-opens the room share sheet once for a host who just created the room. */

import { useEffect } from 'react';

import type { RoomEntryReason } from '../model/RoomUiModule';

export interface AutoShowRoomShareQrInput {
  readonly isHost: boolean;
  readonly entryReason: RoomEntryReason;
  readonly openShare: () => void;
}

export function useAutoShowRoomShareQr(input: AutoShowRoomShareQrInput): void {
  const { isHost, entryReason, openShare } = input;
  useEffect(() => {
    if (isHost) entryReason?.showCreationShareOnce(openShare);
  }, [entryReason, isHost, openShare]);
}
