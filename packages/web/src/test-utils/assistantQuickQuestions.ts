/**
 * The quick-question contract a game's assistant is held to (`GameAssistant.quickQuestions`):
 * some questions, at most the shown count, no repeats, each short enough to read whole on its
 * chip at the phone width (`ASSISTANT_QUICK_QUESTION_MAX_LENGTH`).
 */

import { expect } from 'vitest';

import { ASSISTANT_QUICK_QUESTION_MAX_LENGTH } from '@/features/assistant/model/GameAssistant';

export function expectQuickQuestionsFit(questions: readonly string[], shownCount: number): void {
  expect(questions.length).toBeGreaterThan(0);
  expect(questions.length).toBeLessThanOrEqual(shownCount);
  expect(new Set(questions).size).toBe(questions.length);
  for (const question of questions) {
    expect(question.length, question).toBeLessThanOrEqual(ASSISTANT_QUICK_QUESTION_MAX_LENGTH);
  }
}
