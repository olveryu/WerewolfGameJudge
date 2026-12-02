/**
 * AssistantBubbleFab - the draggable floating entry that opens the assistant window.
 *
 * A registered room primitive (eslint `BUTTON_PRIMITIVES`): the one floating action key that
 * follows the finger and the arrow keys, so it owns its own round, pulsing look instead of a
 * shared button sheet.
 */
import type { BubbleDragHandlers } from '@/features/assistant/hooks/useBubbleDrag';
import IconSparklesOutline from '~icons/ion/sparkles-outline';

/** Renders the floating key; gestures, keys and the open click come from `useBubbleDrag`. */
export function AssistantBubbleFab({ drag }: { readonly drag: BubbleDragHandlers }) {
  return (
    <button
      type="button"
      className="assistant-bubble"
      data-dragging={drag.isDragging}
      aria-label="小助手，可用方向键移动"
      aria-haspopup="dialog"
      onPointerDown={drag.handlePointerDown}
      onPointerMove={drag.handlePointerMove}
      onPointerUp={drag.handlePointerUp}
      onPointerCancel={drag.handlePointerCancel}
      onLostPointerCapture={drag.handleLostPointerCapture}
      onKeyDown={drag.handleKeyDown}
      onClick={drag.handleClick}
    >
      <IconSparklesOutline className="assistant-bubble-icon" aria-hidden />
      <span className="assistant-bubble-label" aria-hidden>
        小助手
      </span>
    </button>
  );
}
