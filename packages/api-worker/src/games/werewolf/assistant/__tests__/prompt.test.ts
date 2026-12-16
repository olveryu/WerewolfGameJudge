/** The Werewolf assistant turn: each ask kind's text and output budget, built on the Worker. */

import { describe, expect, it } from 'vitest';

import { ASSISTANT_CHAT_MAX_TOKENS } from '../../../../features/assistant/assistantRoute';
import { buildWerewolfTurn } from '../prompt';

describe('buildWerewolfTurn', () => {
  it('sends a chat question as written', () => {
    expect(buildWerewolfTurn({ kind: 'chat', text: '女巫第一晚救不救？' })).toEqual({
      text: '女巫第一晚救不救？',
      maxTokens: ASSISTANT_CHAT_MAX_TOKENS,
    });
  });

  it('asks for a role guide by role id', () => {
    const turn = buildWerewolfTurn({ kind: 'roleIntro', roleId: 'seer' });
    expect(turn.text).toContain('预言家');
    expect(turn.maxTokens).toBe(1024);
  });

  it('puts the analyst instructions before the player notes, with the long budget', () => {
    const notes = '1号：首置位发言，跳预言家，查杀3号';
    const turn = buildWerewolfTurn({ kind: 'notepadAnalysis', text: notes });
    expect(turn.text.endsWith(`\n\n${notes}`)).toBe(true);
    const instructions = turn.text.slice(0, -notes.length);
    expect(instructions).toContain('[输出结构]');
    expect(instructions).not.toContain(notes);
    expect(turn.maxTokens).toBe(10_000);
  });
});
