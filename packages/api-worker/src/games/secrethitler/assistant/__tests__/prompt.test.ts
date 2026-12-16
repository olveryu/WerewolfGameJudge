/**
 * The Secret Hitler assistant prompt: every viewer-context line renders on the Worker, and only
 * when set.
 */

import {
  type SecrethitlerAssistantContext,
  secrethitlerAssistantContextSchema,
} from '@game-judge/game-engine/games/secrethitler/public';
import { describe, expect, it } from 'vitest';

import { ASSISTANT_CHAT_MAX_TOKENS } from '../../../../features/assistant/assistantRoute';
import { buildSecrethitlerSystemPrompt, buildSecrethitlerTurn } from '../prompt';

const BASE: SecrethitlerAssistantContext = secrethitlerAssistantContextSchema.parse({
  phase: 'election',
  mySeat: 2,
  myIdentity: 'fascist',
  playerCount: 7,
  livingSeats: [0, 1, 2, 3, 4, 5, 6],
  presidentSeat: 0,
  chancellorSeat: null,
  electionTracker: 1,
  liberalPolicies: 1,
  fascistPolicies: 2,
  vetoUnlocked: false,
  myHand: null,
  policyPreview: null,
  knownFascists: [],
  myInvestigation: null,
  winner: null,
});

function lines(context: SecrethitlerAssistantContext): string[] {
  return buildSecrethitlerSystemPrompt(secrethitlerAssistantContextSchema.parse(context)).split(
    '\n',
  );
}

describe('buildSecrethitlerSystemPrompt', () => {
  it('renders the public table: phase, seat, identities, powers and tracks', () => {
    expect(lines(BASE)).toEqual(
      expect.arrayContaining([
        '- 阶段: 总统提名总理',
        '- 我的座位: 3号',
        '- 总玩家数: 7 人',
        '- 本局身份: 自由派 4、法西斯 2、希特勒 1',
        '- 法西斯政策权力: 第1张无权力，第2张调查身份，第3张特别选举，第4张处决，第5张处决，第6张无权力',
        '- 我的身份: 法西斯',
        '- 存活座位: 1号、2号、3号、4号、5号、6号、7号',
        '- 总统: 1号',
        '- 已施行: 自由派 1 张、法西斯 2 张',
        '- 选举失败计数: 1',
        '- 否决权: 未解锁',
      ]),
    );
  });

  it('leaves out every optional line that is not set', () => {
    const rendered = lines(BASE);
    for (const label of [
      '总理',
      '我手里的政策',
      '我预览到的牌堆顶',
      '我认出的同伴',
      '我的调查结果',
      '结果',
    ]) {
      expect(rendered.filter((line) => line.startsWith(`- ${label}: `))).toEqual([]);
    }
  });

  it('renders the night teammates the viewer recognizes', () => {
    const context: SecrethitlerAssistantContext = {
      ...BASE,
      phase: 'night',
      knownFascists: [
        { seat: 4, identity: 'fascist' },
        { seat: 6, identity: 'hitler' },
      ],
    };
    expect(lines(context)).toEqual(
      expect.arrayContaining(['- 我认出的同伴: 5号 是法西斯', '- 我认出的同伴: 7号 是希特勒']),
    );
  });

  it('renders the legislator’s own hand and the president’s peek', () => {
    expect(
      lines({
        ...BASE,
        phase: 'legislativePresident',
        chancellorSeat: 3,
        myHand: ['liberal', 'fascist', 'fascist'],
      }),
    ).toEqual(expect.arrayContaining(['- 总理: 4号', '- 我手里的政策: 自由派、法西斯、法西斯']));
    expect(
      lines({ ...BASE, phase: 'executive', policyPreview: ['fascist', 'liberal', 'fascist'] }),
    ).toContain('- 我预览到的牌堆顶: 法西斯、自由派、法西斯');
  });

  it('renders the investigating president’s own result', () => {
    expect(
      lines({
        ...BASE,
        phase: 'investigationResult',
        myInvestigation: { targetSeat: 5, faction: 'liberal' },
      }),
    ).toContain('- 我的调查结果: 6号 是自由派');
  });

  it('renders the veto state and the winner', () => {
    expect(lines({ ...BASE, vetoUnlocked: true })).toContain('- 否决权: 已解锁');
    expect(lines({ ...BASE, phase: 'ended', winner: 'liberal' })).toContain('- 结果: 自由派获胜');
  });
});

describe('buildSecrethitlerTurn', () => {
  it('sends the player’s text with the shared chat budget', () => {
    expect(buildSecrethitlerTurn({ kind: 'chat', text: '该不该投他？' })).toEqual({
      text: '该不该投他？',
      maxTokens: ASSISTANT_CHAT_MAX_TOKENS,
    });
  });
});
