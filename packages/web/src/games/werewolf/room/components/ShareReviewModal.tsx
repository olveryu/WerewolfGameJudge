/**
 * ShareReviewModal — the host picks the seats allowed to read 「本局复盘」.
 *
 * Pure display over the shared seat picker in its centred-dialog shell: a multi-select seat list plus confirm and cancel,
 * reported through callbacks. The selection draft is seeded once on mount from
 * `currentAllowedSeats`; the caller mounts this only while it is open, so every opening starts
 * from the authoritative set and later room snapshots never overwrite the draft.
 */
import './EndPickIntro.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useState } from 'react';

import lock from '@/assets/journal/lock.webp';
import { InkWash } from '@/components/InkWash';
import type { SubmitKey } from '@/components/keyPress';
import { RoomPlayerPickDialog } from '@/features/room/components/RoomPlayerPickList';
import { publicSeatPortrait } from '@/features/room/model/RoomBoardStatus';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { TESTIDS } from '@/testids';

interface SeatInfo {
  /** 0-based seat index */
  readonly seat: number;
  readonly displayName: string;
}

export function ShareReviewModal({
  source,
  open,
  onExitComplete,
  seats,
  currentAllowedSeats,
  confirmKey,
  onClose,
}: {
  readonly open: boolean;
  readonly source?: RoomSeatDataSource;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  readonly seats: readonly SeatInfo[];
  /** Authorized seats at open time; seeds the selection draft. */
  readonly currentAllowedSeats: readonly number[];
  /** The grant's confirm key for the picked seats (a room submit key). */
  readonly confirmKey: (selectedSeats: readonly number[]) => SubmitKey;
  readonly onClose: () => void;
}) {
  // Seed from the authorized set, dropping seats not offered (e.g. the host's own seat).
  const [initialSelection] = useState<readonly number[]>(() => {
    const visibleSeatSet = new Set(seats.map((seat) => seat.seat));
    return currentAllowedSeats.filter((seat) => visibleSeatSet.has(seat));
  });

  return (
    <RoomPlayerPickDialog
      compactRows
      open={open}
      onExitComplete={onExitComplete}
      title="授权查看本局复盘"
      intro={
        <div className="end-pick-intro">
          <InkWash src={lock} />
          <span>选择可以查看「本局复盘」的玩家</span>
        </div>
      }
      mode={{ kind: 'any' }}
      initialSelection={initialSelection}
      players={seats.map(({ seat, displayName }) => ({
        seat,
        displayName,
        portrait: source && publicSeatPortrait(source, seat),
        label: `${formatSeat(seat)} ${displayName}`,
        tag: null,
        isPreselected: false,
        disabledReason: null,
      }))}
      confirmLabel="确认"
      confirmKey={(picked) => confirmKey([...picked].sort((a, b) => a - b))}
      onClose={onClose}
      testIds={{
        modal: TESTIDS.shareReviewModal,
        row: TESTIDS.shareReviewSeat,
        confirm: TESTIDS.shareReviewConfirmButton,
      }}
    />
  );
}
