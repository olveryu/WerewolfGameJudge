import quill from '@/assets/journal/quill.webp';
import { InkWash } from '@/components/InkWash';
import type { AssistantMessage } from '@/features/assistant/model/AssistantMessage';

import { SimpleMarkdown } from './SimpleMarkdown';
import { TypingIndicator } from './TypingIndicator';

/** An ink question slip or a paper answer, including the pending reply. */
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
          <span className="assistant-message-seal" aria-hidden>
            问
          </span>
        </div>
      ) : (
        <article className="assistant-message" aria-label="小助手回复">
          <header className="assistant-reply-heading" aria-hidden>
            <InkWash src={quill} className="assistant-reply-quill" />
            小助手
            <span className="assistant-message-seal">答</span>
          </header>
          {message.content ? <SimpleMarkdown content={message.content} /> : <TypingIndicator />}
          {isStreaming && message.content && (
            <span className="assistant-cursor" aria-hidden>
              ▊
            </span>
          )}
        </article>
      )}
    </div>
  );
}
