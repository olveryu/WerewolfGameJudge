/** Paged seat board used by every game room; a page holds 12 rows. */
import './RoomSeatBoard.css';

import { memo, Suspense, useRef, useState, useSyncExternalStore } from 'react';

import { IconButton } from '@/components/IconButton';
import { useGroupHold } from '@/components/keyGroup';
import { TextField } from '@/components/TextField';
import { useSeatDecorationsPreference } from '@/features/product/hooks/useSeatDecorationsPreference';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import { displaySettings } from '@/features/settings/displaySettings';
import { resolveResidentDecorations } from '@/scene/residentDecorations';
import { TESTIDS } from '@/testids';
import {
  useViewportWidth,
  WINDOW_COMPACT_MAX_WIDTH,
  type WindowArrangement,
} from '@/theme/windowClass';
import IconChevronBack from '~icons/ion/chevron-back';
import IconChevronForward from '~icons/ion/chevron-forward';

import { RoomSceneLayerBoundary } from './RoomSceneLayerBoundary';
import { RoomSeatSceneCanvas } from './RoomSeatScene';
import { RoomSeatTile } from './RoomSeatTile';

const ROWS_PER_PAGE = 12;

/**
 * Six columns from this viewport width: each seat tile stays at least about 112px wide (a 768px
 * window, less the column's 16px gutters and 12px gaps). A content threshold, not a window class.
 */
const SEAT_GRID_SIX_COLUMNS_MIN_VIEWPORT = 768;

/**
 * Seats per column count in the split room's pane, which is as tall as the window and holds three
 * rows (RoomSeatBoard.css): up to six seats in three columns (five as three and two, never four
 * and a lone one), up to twelve in four, more in five (fifteen in three rows; more scroll).
 */
const PANE_THREE_COLUMNS_MAX_SEATS = 6;
const PANE_FOUR_COLUMNS_MAX_SEATS = 12;

/**
 * Column count. In the column room the viewport stands in for the board's own width, the board
 * spanning the column (RoomShell's seat column and SceneBench), the viewport less 16px gutters on
 * each side. In the split room's pane the seat count decides, the pane's height sizing the tiles.
 */
function getSeatGridColumns(
  arrangement: WindowArrangement,
  viewportWidth: number,
  seatCount: number,
): number {
  if (arrangement === 'split') {
    if (seatCount <= PANE_THREE_COLUMNS_MAX_SEATS) return 3;
    if (seatCount <= PANE_FOUR_COLUMNS_MAX_SEATS) return 4;
    return 5;
  }
  if (viewportWidth >= SEAT_GRID_SIX_COLUMNS_MIN_VIEWPORT) return 6;
  if (viewportWidth >= WINDOW_COMPACT_MAX_WIDTH) return 5;
  return 4;
}

function SeatPagination({
  page,
  pageCount,
  onPageChange,
}: {
  readonly page: number;
  readonly pageCount: number;
  readonly onPageChange: (page: number) => void;
}) {
  const [draft, setDraft] = useState<{ readonly page: number; readonly text: string } | null>(null);
  const text = draft !== null && draft.page === page ? draft.text : String(page);
  const requested = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  const isInvalid = !(Number.isSafeInteger(requested) && requested >= 1 && requested <= pageCount);
  return (
    <nav className="seat-pagination" aria-label="座位分页" data-testid={TESTIDS.roomSeatPagination}>
      <IconButton
        label="上一页座位"
        icon={<IconChevronBack aria-hidden />}
        disabled={page === 1}
        onClick={() => onPageChange(page - 1)}
        data-testid={TESTIDS.roomSeatPreviousPage}
      />
      <form
        className="seat-pagination-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isInvalid) onPageChange(requested);
        }}
      >
        <span>第</span>
        <span className="seat-pagination-field">
          <TextField
            inputMode="numeric"
            enterKeyHint="go"
            maxLength={String(pageCount).length}
            value={text}
            invalid={isInvalid}
            align="center"
            aria-label="座位页码"
            data-testid={TESTIDS.roomSeatPageInput}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setDraft({ page, text: event.currentTarget.value })}
          />
        </span>
        <span>/ {pageCount} 页</span>
      </form>
      <IconButton
        label="下一页座位"
        icon={<IconChevronForward aria-hidden />}
        disabled={page === pageCount}
        onClick={() => onPageChange(page + 1)}
        data-testid={TESTIDS.roomSeatNextPage}
      />
    </nav>
  );
}

function RoomSeatBoardComponent({
  model,
  arrangement,
}: {
  readonly model: RoomSeatBoardModel;
  /** The room's arrangement: in the split pane the board fits its height (RoomShell.css). */
  readonly arrangement: WindowArrangement;
}) {
  const columns = getSeatGridColumns(arrangement, useViewportWidth(), model.source.count);
  const seatsPerPage = columns * ROWS_PER_PAGE;
  // A room command in flight dims the board too: the room's work, read from its group.
  const isRoomWorking = useGroupHold('RoomSeatBoard', 'any');
  const isBoardDisabled = model.visuallyDisabled || isRoomWorking;
  const pageCount = Math.max(1, Math.ceil(model.source.count / seatsPerPage));
  const [requestedPage, setRequestedPage] = useState(1);
  const page = Math.min(requestedPage, pageCount);
  const firstSeat = (page - 1) * seatsPerPage;
  const visibleSeatCount = Math.min(seatsPerPage, model.source.count - firstSeat);
  const display = useSyncExternalStore(displaySettings.subscribe, displaySettings.getSnapshot);
  const showsResidents = useSeatDecorationsPreference();
  const sceneHostRef = useRef<HTMLDivElement>(null);
  // Set once any part of the scene layer fails (`RoomSceneLayerBoundary`): this board instance then
  // drops the whole layer and the seats render without decorations. The flag is owned by the board,
  // not the room: a remounted board (a game switching back to its seat board) starts clean and
  // loads the layer once more. Frame, flair and pet bitmaps decode again with their retries; a
  // failure the page caches (no WebGL context, an entrance's bitmaps) fails again at once.
  const [hasSceneFailed, setSceneFailed] = useState(false);
  const onSceneFailure = () => setSceneFailed(true);

  // Resident decorations only while the user wants them, motion is allowed, the game allows
  // them for the seat and the scene layer has not failed; the layer loads only when some visible
  // seat has one.
  const seats = Array.from({ length: visibleSeatCount }, (_, offset) => {
    const seatModel = model.source.getSeat(firstSeat + offset);
    const residents =
      showsResidents && !hasSceneFailed && seatModel.decorationsEnabled && seatModel.player !== null
        ? resolveResidentDecorations(seatModel.player)
        : null;
    return { seatModel, residents };
  });
  const isSceneActive = seats.some(({ residents }) => residents !== null);

  const goToPage = (nextPage: number) => {
    if (!Number.isSafeInteger(nextPage) || nextPage < 1 || nextPage > pageCount) {
      throw new Error(`Room seat page is out of range: ${nextPage}`);
    }
    setRequestedPage(nextPage);
  };

  return (
    <>
      {pageCount > 1 && (
        <SeatPagination page={page} pageCount={pageCount} onPageChange={goToPage} />
      )}
      <div
        className="seat-grid"
        data-fit={arrangement === 'split' ? 'pane' : 'column'}
        style={{ '--seat-columns': columns }}
        data-testid={TESTIDS.roomSeatGrid}
        data-disabled={isBoardDisabled}
      >
        {seats.map(({ seatModel, residents }) => (
          <RoomSeatTile
            key={seatModel.seat}
            model={seatModel}
            isBoardDisabled={isBoardDisabled}
            onPress={model.onSeatPress}
            onLongPress={model.onBotSeatLongPress}
            residents={residents}
            sceneHostRef={sceneHostRef}
            onSceneFailure={onSceneFailure}
          />
        ))}
        {isSceneActive && (
          <div ref={sceneHostRef} className="seat-scene-host" aria-hidden>
            <RoomSceneLayerBoundary part="canvas" onFailure={onSceneFailure}>
              <Suspense fallback={null}>
                <RoomSeatSceneCanvas hostRef={sceneHostRef} frameRate={display.sceneFrameRate} />
              </Suspense>
            </RoomSceneLayerBoundary>
          </div>
        )}
      </div>
    </>
  );
}

export const RoomSeatBoard = memo(RoomSeatBoardComponent);
