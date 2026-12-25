import type { ToolboxView } from '@game-judge/game-engine/games/toolbox/public';
import { describe, expect, it } from 'vitest';

import { decryptoAssistant } from '@/games/decrypto/assistant';
import { drawbluffAssistant } from '@/games/drawbluff/assistant';
import { drawguessAssistant } from '@/games/drawguess/assistant';
import { fibkingAssistant } from '@/games/fibking/assistant';
import { foreheadAssistant } from '@/games/forehead/assistant';
import { pictionaryAssistant } from '@/games/pictionary/assistant';
import { spotmatchAssistant } from '@/games/spotmatch/assistant';
import { storyrelayAssistant } from '@/games/storyrelay/assistant';
import { toolboxAssistant } from '@/games/toolbox/assistant';
import { undercoverAssistant } from '@/games/undercover/assistant';

describe('public rules assistant projections', () => {
  it.each([
    [fibkingAssistant, 'ongoing', '描述与指认'],
    [undercoverAssistant, 'viewing', '查看词卡'],
    [pictionaryAssistant, 'answering', '画画'],
    [storyrelayAssistant, 'answering', '续写'],
    [drawguessAssistant, { kind: 'drawing' }, '作画与猜词'],
    [drawbluffAssistant, { kind: 'playing' }, '编写假答案'],
    [spotmatchAssistant, { kind: 'playing' }, '寻找共同图案'],
    [
      decryptoAssistant,
      { kind: 'playing', game: { step: 'guess', code: 'private' } },
      '解码与拦截',
    ],
    [foreheadAssistant, { kind: 'playing' }, '提问与猜牌'],
  ] as const)(
    '$0.title uses the human seat, never the controlled bot or private payload',
    (assistant, phase, label) => {
      const state = {
        phase,
        stepIndex: 1,
        config: { numberOfPlayers: 5 },
        hostUserId: 'host',
        roster: { 0: { seat: 0, kind: 'bot' }, 1: { seat: 1, userId: 'me' } },
        match: { stage: 'writing', privatePictures: ['private'] },
        controlledSeat: 0,
        round: { answer: 'private' },
        canvas: 'private',
      } as never;
      expect(assistant.isSeated(state, 'me')).toBe(true);
      expect(assistant.isSeated(state, 'host')).toBe(false);
      expect(assistant.buildContext(state, 'me')).toStrictEqual({ phase: label, mySeat: 1 });
      expect(assistant.buildContext(state, 'host')).toStrictEqual({ phase: label, mySeat: null });
      const questions = assistant.quickQuestions(state, 'host');
      expect(questions.length).toBeGreaterThanOrEqual(2);
      expect(new Set(questions.map((q) => q.art)).size).toBe(questions.length);
    },
  );

  it('uses only the toolbox viewer participation for scope, without inventing a seat', () => {
    const state = {
      viewerUserId: 'me',
      isViewerMember: true,
      phase: { kind: 'active', participation: { kind: 'participant', hand: [2] } },
      dice: { cup: [6] },
    } as unknown as ToolboxView;
    expect(toolboxAssistant.isSeated(state, 'me')).toBe(true);
    expect(toolboxAssistant.isSeated(state, 'other')).toBe(false);
    expect(toolboxAssistant.buildContext(state, 'me')).toStrictEqual({
      phase: '身份进行中',
      mySeat: null,
    });
  });
});
