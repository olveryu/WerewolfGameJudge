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
      {message.role === 'user' ? (
        <div className="assistant-message">
          <span className="visually-hidden">你发送：</span>
          <p className="assistant-message-text">{message.content}</p>
        </div>
      ) : (
        <article className="assistant-message" aria-label="小助手回复">
          <SimpleMarkdown content={message.content} />
          {isStreaming && (
            <span className="assistant-cursor" aria-hidden>
              ▊
            </span>
          )}
        </article>
      )}
    </div>
  );
}
