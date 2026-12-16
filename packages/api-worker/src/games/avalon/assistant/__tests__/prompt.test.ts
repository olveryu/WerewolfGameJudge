/** The Avalon assistant prompt: every viewer-context line renders on the Worker, and only when set. */

import {
  type AvalonAssistantContext,
  avalonAssistantContextSchema,
} from '@game-judge/game-engine/games/avalon/public';
import { describe, expect, it } from 'vitest';

import { ASSISTANT_CHAT_MAX_TOKENS } from '../../../../features/assistant/assistantRoute';
import { buildAvalonSystemPrompt, buildAvalonTurn } from '../prompt';

const BASE: AvalonAssistantContext = avalonAssistantContextSchema.parse({
  phase: 'nominate',
  mySeat: 1,
  myRole: 'merlin',
  playerCount: 7,
  leaderSeat: 0,
  questResults: ['success', 'fail'],
  rejectStreak: 2,
  vetoLimit: 5,
  proposedSeats: null,
  teamSeats: null,
  evilPeers: null,
  merlinSees: null,
  percivalSees: null,
  ladyHolderSeat: null,
  ladyChecks: [],
  myLadyResult: null,
  winner: null,
});

function lines(context: AvalonAssistantContext): string[] {
  return buildAvalonSystemPrompt(avalonAssistantContextSchema.parse(context)).split('\n');
}

describe('buildAvalonSystemPrompt', () => {
  it('renders the public table: phase, seat, board, quest track and leader', () => {
    expect(lines(BASE)).toEqual(
      expect.arrayContaining([
        '- 阶段: 队长组队',
        '- 我的座位: 2号',
        '- 总玩家数: 7 人',
        '- 本局板子: 梅林、派西维尔、忠臣、忠臣、莫甘娜、刺客、奥伯伦',
        '- 五轮任务人数: 2人 / 3人 / 3人 / 4人（需2张失败） / 4人',
        '- 我的身份: 梅林',
        '- 当前队长: 1号',
        '- 任务记录: 成功、失败',
        '- 连续否决: 2 / 5',
      ]),
    );
  });

  it('leaves out every optional line that is not set', () => {
    const rendered = lines(BASE);
    for (const label of [
      '提名队伍',
      '任务队伍',
      '我认出的坏人同伴',
      '我看到的坏人',
      '我看到的梅林/莫甘娜（分不清）',
      '湖仙持有者',
      '湖仙记录',
      '我的湖仙结果',
      '结果',
    ]) {
      expect(rendered.filter((line) => line.startsWith(`- ${label}: `))).toEqual([]);
    }
  });

  it('renders the teams under vote and on the quest', () => {
    expect(lines({ ...BASE, phase: 'vote', proposedSeats: [0, 2] })).toContain(
      '- 提名队伍: 1号、3号',
    );
    expect(lines({ ...BASE, phase: 'quest', teamSeats: [1, 4] })).toContain('- 任务队伍: 2号、5号');
  });

  it('renders each role’s night sight only while the context carries it', () => {
    expect(lines({ ...BASE, phase: 'night', myRole: 'morgana', evilPeers: [5] })).toContain(
      '- 我认出的坏人同伴: 6号',
    );
    expect(lines({ ...BASE, phase: 'night', myRole: 'merlin', merlinSees: [4, 6] })).toContain(
      '- 我看到的坏人: 5号、7号',
    );
    expect(lines({ ...BASE, phase: 'night', myRole: 'percival', percivalSees: [0, 4] })).toContain(
      '- 我看到的梅林/莫甘娜（分不清）: 1号、5号',
    );
    // An Oberon-like empty sight still says so instead of dropping the line.
    expect(lines({ ...BASE, phase: 'night', myRole: 'morgana', evilPeers: [] })).toContain(
      '- 我认出的坏人同伴: 无',
    );
  });

  it('renders the public lady chain and the holder’s own result', () => {
    const context: AvalonAssistantContext = {
      ...BASE,
      phase: 'lady',
      ladyHolderSeat: 3,
      ladyChecks: [{ holderSeat: 6, targetSeat: 3 }],
      myLadyResult: { targetSeat: 2, faction: 'evil' },
    };
    expect(lines(context)).toEqual(
      expect.arrayContaining([
        '- 湖仙持有者: 4号',
        '- 湖仙记录: 7号 查验了 4号',
        '- 我的湖仙结果: 3号 是坏人',
      ]),
    );
  });

  it('renders the winner once the game ends', () => {
    expect(lines({ ...BASE, phase: 'ended', winner: 'evil' })).toContain('- 结果: 坏人获胜');
  });
});

describe('buildAvalonTurn', () => {
  it('sends the player’s text with the shared chat budget', () => {
    expect(buildAvalonTurn({ kind: 'chat', text: '该不该投赞成？' })).toEqual({
      text: '该不该投赞成？',
      maxTokens: ASSISTANT_CHAT_MAX_TOKENS,
    });
  });
});
