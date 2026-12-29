/** One Pictionary gallery entry: the shared relay entry around the drawing, text or blank leg. */

import type {
  PictionaryEntry,
  PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import { InkIcon } from '@/components/InkIcon';
import { GalleryRelayEntry } from '@/features/room/components/GalleryRelayEntry';
import { GalleryRevealText } from '@/features/room/components/GalleryRevealText';
import type { RevealTiming } from '@/features/room/hooks/useRevealProgress';
import {
  getPictionarySeatDisplayName,
  PICTIONARY_MISSED_ENTRY_TEXT,
} from '@/games/pictionary/model/pictionarySelectors';
import type { ServerClock } from '@/services/serverClock';
import { TESTIDS } from '@/testids';

import { PictionaryDrawingImage } from './PictionaryDrawingImage';
import { PictionaryGalleryDrawing } from './PictionaryGalleryDrawing';

const ENTRY_KIND_LABELS = { drawing: '画作', text: '文字', missed: '未完成' } as const;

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
  const authorName = getPictionarySeatDisplayName(state, entry.authorSeat);
  return (
    <GalleryRelayEntry
      step={entryIndex + 1}
      stepTotal={state.stepIndex + 1}
      author={authorName}
      isCurrent={isCurrent}
      isLast={isLast}
      label={ENTRY_KIND_LABELS[entry.kind]}
      tone={entry.kind === 'missed' ? 'missed' : 'normal'}
      testId={TESTIDS.pictionaryGalleryEntry}
      content={
        entry.kind === 'drawing' ? (
          state.phase === 'gallery' ? (
            <PictionaryGalleryDrawing
              roomCode={state.roomCode}
              scope={scope}
              entry={entry}
              label={`${authorName} 的画作`}
              timing={timing}
              clock={clock}
            />
          ) : (
            <PictionaryDrawingImage
              roomCode={state.roomCode}
              entryId={entry.id}
              label={`${authorName} 的画作`}
              controlledSeat={null}
            />
          )
        ) : entry.kind === 'text' ? (
          <p className="pictionary-gallery-text">
            <GalleryRevealText text={entry.text} timing={timing} clock={clock} />
          </p>
        ) : (
          <div className="pictionary-gallery-missed">
            <InkIcon name="close" />
            <p>
              {PICTIONARY_MISSED_ENTRY_TEXT}
              <span className="pictionary-gallery-missed-hint">
                原本需要{entry.expectedKind === 'drawing' ? '画一幅画' : '写下猜测'}
              </span>
            </p>
          </div>
        )
      }
    />
  );
}
