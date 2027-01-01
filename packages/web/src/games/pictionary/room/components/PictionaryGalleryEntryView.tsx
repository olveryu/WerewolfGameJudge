/** One Pictionary gallery entry: the shared relay entry around the drawing, text or blank leg. */

import type {
  PictionaryEntry,
  PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { GalleryRelayEntry } from '@/features/room/components/GalleryRelayEntry';
import { GalleryRevealText } from '@/features/room/components/GalleryRevealText';
import type { RevealTiming } from '@/features/room/hooks/useRevealProgress';
import {
  PICTIONARY_MISSED_ENTRY_TEXT,
  pictionaryLeg,
} from '@/games/pictionary/model/pictionarySelectors';
import type { ServerClock } from '@/services/serverClock';
import { TESTIDS } from '@/testids';

import { PictionaryDrawingImage } from './PictionaryDrawingImage';
import { PictionaryGalleryDrawing } from './PictionaryGalleryDrawing';

/** Renders one revealed entry; supplied to GalleryAlbumStage as its renderEntry. */
export function PictionaryGalleryEntryView({
  state,
  entry,
  entryIndex,
  isCurrent,
  isLast,
  timing = null,
  clock = null,
  scope,
}: {
  readonly state: PictionaryState;
  readonly entry: PictionaryEntry;
  readonly entryIndex: number;
  /** The entry the gallery is revealing now. */
  readonly isCurrent: boolean;
  /** The last entry drawn in the chain. */
  readonly isLast: boolean;
  readonly timing?: RevealTiming | null;
  readonly clock?: ServerClock | null;
  readonly scope?: string;
}) {
  const leg = pictionaryLeg(state, entry, entryIndex);
  return (
    <GalleryRelayEntry
      {...leg}
      isCurrent={isCurrent}
      isLast={isLast}
      isMissing={entry.kind === 'missed'}
      testId={TESTIDS.pictionaryGalleryEntry}
      content={
        entry.kind === 'drawing' ? (
          state.phase === 'gallery' ? (
            <PictionaryGalleryDrawing
              roomCode={state.roomCode}
              scope={scope}
              entry={entry}
              label={`${leg.author} 的画作`}
              timing={timing}
              clock={clock}
            />
          ) : (
            <PictionaryDrawingImage
              roomCode={state.roomCode}
              entryId={entry.id}
              label={`${leg.author} 的画作`}
              controlledSeat={null}
            />
          )
        ) : entry.kind === 'text' ? (
          <GalleryRevealText text={entry.text} timing={timing} clock={clock} />
        ) : (
          PICTIONARY_MISSED_ENTRY_TEXT
        )
      }
    />
  );
}
