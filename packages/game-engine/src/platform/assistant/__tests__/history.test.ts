/**
 * The history an ask sends: whatever the earlier replies were, the next ask passes the Worker's
 * request schema (a reply's token budget bounds no character count).
 */

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  ASSISTANT_MAX_HISTORY_CONTENT_LENGTH,
  ASSISTANT_MAX_HISTORY_MESSAGES,
  assistantChatAskSchema,
  createAssistantRequestSchema,
  toAssistantHistory,
} from '../index';

const requestSchema = createAssistantRequestSchema(z.strictObject({}), assistantChatAskSchema);

describe('toAssistantHistory', () => {
  it('lets the next ask through after a reply longer than the history entry limit', () => {
    const longReply = '长'.repeat(ASSISTANT_MAX_HISTORY_CONTENT_LENGTH * 3);
    const history = toAssistantHistory([
      { role: 'user', content: '分析我的笔记' },
      { role: 'assistant', content: longReply },
    ]);

    expect(history).toEqual([
      { role: 'user', content: '分析我的笔记' },
      { role: 'assistant', content: longReply.slice(0, ASSISTANT_MAX_HISTORY_CONTENT_LENGTH) },
    ]);
    expect(
      requestSchema.safeParse({ context: {}, history, ask: { kind: 'chat', text: '接着说' } })
        .success,
    ).toBe(true);
  });

  it('keeps only the most recent messages, role and content only', () => {
    const messages = Array.from({ length: ASSISTANT_MAX_HISTORY_MESSAGES + 3 }, (_, index) => ({
      id: `m${index}`,
      timestamp: index,
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `message ${index}`,
    }));

    expect(toAssistantHistory(messages)).toEqual(
      messages
        .slice(-ASSISTANT_MAX_HISTORY_MESSAGES)
        .map(({ role, content }) => ({ role, content })),
    );
  });

  it('fails fast on an empty message (a placeholder never enters the history)', () => {
    expect(() => toAssistantHistory([{ role: 'assistant', content: '' }])).toThrow(
      'Assistant history message is empty',
    );
  });
});
