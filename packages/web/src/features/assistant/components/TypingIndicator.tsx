/**
 * TypingIndicator - three bouncing dots while the AI is preparing its reply: an indeterminate
 * progress bar, not a live region (a transitional state is not announced; the reply is).
 */

export function TypingIndicator() {
  return (
    <div className="assistant-message-row" data-role="assistant">
      <div className="assistant-typing" role="progressbar" aria-label="AI 正在输入">
        <span className="assistant-typing-dot" />
        <span className="assistant-typing-dot" />
        <span className="assistant-typing-dot" />
      </div>
    </div>
  );
}
