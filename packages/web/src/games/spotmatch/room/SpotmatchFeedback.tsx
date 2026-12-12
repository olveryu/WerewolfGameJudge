/**
 * The board's live feedback (idle, a match, a wrong pick, a notice): in the stage HUD's context
 * slot when the room renders the HUD, otherwise in its own panel. The board and the UI gallery's
 * stage-HUD page both render it.
 */
import { SPOTMATCH_SUCCESS_PAUSE_MS } from '@game-judge/game-engine/games/spotmatch/public';
import type { Ref } from 'react';

import type { RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';

export interface SpotmatchBoardFeedback {
  readonly kind: 'idle' | 'success' | 'wrong' | 'notice';
  readonly title: string;
  readonly detail: string;
  readonly until: number;
}

export function SpotmatchFeedbackPanel({
  feedback,
  hud,
  progress,
}: {
  readonly feedback: SpotmatchBoardFeedback;
  readonly hud: RoomStageHudRenderer | undefined;
  /** The success pause's progress bar, animated by the card flight. */
  readonly progress?: Ref<HTMLSpanElement>;
}) {
  const tone =
    feedback.kind === 'success' ? 'success' : feedback.kind === 'wrong' ? 'danger' : 'neutral';
  const content = (
    <div className="spotmatch-feedback" key={`${feedback.kind}:${feedback.until}`}>
      <svg
        className="spotmatch-feedback-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path
          d={
            feedback.kind === 'success'
              ? 'm6 12 4 4 8-8'
              : feedback.kind === 'wrong'
                ? 'm8 8 8 8m0-8-8 8'
                : 'M8 12h8m-4-4v8'
          }
        />
      </svg>
      <div className="spotmatch-feedback-copy" role="status" aria-live="polite" aria-atomic="true">
        <strong>{feedback.title}</strong>
        <span className={hud ? 'visually-hidden' : undefined}>{feedback.detail}</span>
      </div>
      {feedback.kind === 'success' && (
        <span className="spotmatch-pause-label" aria-hidden="true">
          {SPOTMATCH_SUCCESS_PAUSE_MS / 1000} 秒
        </span>
      )}
      {feedback.kind === 'success' && (
        <span className="spotmatch-pause-progress" ref={progress} aria-hidden="true" />
      )}
    </div>
  );
  return (
    <div className="spotmatch-feedback-panel" data-inline={hud !== undefined || undefined}>
      {hud ? hud(content, tone) : <RoomStagePanel tone={tone}>{content}</RoomStagePanel>}
    </div>
  );
}
