/**
 * AIChatBubbleFab - the draggable floating entry that opens the werewolf chat.
 *
 * A registered room primitive (eslint `BUTTON_PRIMITIVES`): the one floating action key that
 * follows the finger, so it owns its own round, pulsing look instead of a shared button sheet.
 */
import IconSparklesOutline from '~icons/ion/sparkles-outline';

import type { BubbleDragHandlers } from './useBubbleDrag';

/** Renders the floating key; the drag gesture and the open click come from `useBubbleDrag`. */
export function AIChatBubbleFab({ drag }: { readonly drag: BubbleDragHandlers }) {
  return (
    <button
      type="button"
      className="ai-chat-bubble"
      aria-haspopup="dialog"
      onPointerDown={drag.handlePointerDown}
      onPointerMove={drag.handlePointerMove}
      onPointerUp={drag.handlePointerUp}
      onPointerCancel={drag.handlePointerCancel}
      onClick={drag.handleClick}
    >
      <IconSparklesOutline className="ai-chat-bubble-icon" aria-hidden />
      <span className="ai-chat-bubble-label">小助手</span>
    </button>
  );
}
