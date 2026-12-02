/**
 * MessageBubble - Single chat message bubble
 *
 * User messages are right-aligned on the primary color; AI messages are left-aligned and
 * rendered as Markdown, with a blinking cursor ▊ while streaming.
 */

import type { AssistantMessage } from '@/features/assistant/model/AssistantMessage';

import { SimpleMarkdown } from './SimpleMarkdown';

export function MessageBubble({
  message,
  isStreaming,
}: {
  readonly message: AssistantMessage;
  /** Whether currently streaming (shows blinking cursor) */
  readonly isStreaming: boolean;
}) {
  return (
    <div className="assistant-message-row" data-role={message.role}>
      <div className="assistant-message">
        {message.role === 'user' ? (
          <p className="assistant-message-text">{message.content}</p>
        ) : (
          <>
            <SimpleMarkdown content={message.content} />
            {isStreaming && (
              <span className="assistant-cursor" aria-hidden>
                ▊
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
