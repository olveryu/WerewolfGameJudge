/** TypingIndicator - three bouncing dots while the AI is preparing its reply. */

export function TypingIndicator() {
  return (
    <div className="assistant-message-row" data-role="assistant">
      <div className="assistant-typing" role="status" aria-label="AI 正在输入">
        <span className="assistant-typing-dot" />
        <span className="assistant-typing-dot" />
        <span className="assistant-typing-dot" />
      </div>
    </div>
  );
}
