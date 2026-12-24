/**
 * AssistantBubbleFab - the draggable floating entry that opens the assistant window.
 *
 * A registered room primitive (eslint `BUTTON_PRIMITIVES`): the one floating action key that
 * follows the finger, so it owns its own round, pulsing look instead of a shared button sheet.
 */
import { InkIcon } from '@/components/InkIcon';
import type { BubbleDragHandlers } from '@/features/assistant/hooks/useBubbleDrag';
import { TESTIDS } from '@/testids';

/** Renders the floating key; the drag gesture and the open click come from `useBubbleDrag`. */
export function AssistantBubbleFab({ drag }: { readonly drag: BubbleDragHandlers }) {
  return (
    <button
      type="button"
      className="assistant-bubble"
      data-press
      data-dragging={drag.isDragging}
      aria-haspopup="dialog"
      onPointerDown={drag.handlePointerDown}
      onPointerMove={drag.handlePointerMove}
      onPointerUp={drag.handlePointerUp}
      onPointerCancel={drag.handlePointerCancel}
      onLostPointerCapture={drag.handleLostPointerCapture}
      onClick={drag.handleClick}
      data-testid={TESTIDS.assistantBubble}
    >
      <InkIcon name="chat" className="assistant-bubble-icon" />
      <span className="assistant-bubble-label">小助手</span>
    </button>
  );
}
