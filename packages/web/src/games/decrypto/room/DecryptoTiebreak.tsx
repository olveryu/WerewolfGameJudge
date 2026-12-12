/**
 * The tiebreak: each team writes the opponent's four words once, then the host marks them in
 * public. During judging every viewer sees both teams' real words and guesses (the projection
 * opens them); only the host has the judge key.
 */

import type { DecryptoGame, DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { Pressable } from '@/components/Pressable';
import { TextField } from '@/components/TextField';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { DECRYPTO_TEAM_NAMES, type DecryptoTask, otherTeam } from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { pastCluesByNumber } from './DecryptoReference';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

const WORD_MAX_LENGTH = 60;

type Four<T> = readonly [T, T, T, T];

function withItem<T>(items: Four<T>, index: number, value: T): Four<T> {
  return [
    index === 0 ? value : items[0],
    index === 1 ? value : items[1],
    index === 2 ? value : items[2],
    index === 3 ? value : items[3],
  ];
}

export function DecryptoTiebreakSubmit({
  screen,
  game,
  team,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh, shown under the task card. */
  readonly notice: ReactNode;
}) {
  const [guesses, setGuesses] = useState<Four<string>>(['', '', '', '']);
  const fieldId = useId();
  const opponent = otherTeam(team);
  const pastClues = pastCluesByNumber(game.history[opponent]);
  const missing = guesses.filter((word) => word.trim() === '').length;
  const send = commandSubmitKey(DECRYPTO_ACTION_KEYS.tiebreakSubmit, '提交加赛答案', (actionKey) =>
    screen.submit(
      '提交加赛答案',
      {
        type: 'decrypto.tiebreak.submit',
        gameSequence: screen.state.gameSequence,
        guesses: [...guesses],
      },
      { controlledSeat: screen.controlledSeat, actionKey, durable: true },
    ),
  );
  return (
    <DecryptoTaskFrame
      task={task}
      notice={notice}
      hasTextInput
      footer={
        <DecryptoFooter note="全队只交一次，谁先交算谁的">
          <Button
            fullWidth
            size="lg"
            data-testid={TESTIDS.decryptoTiebreakSubmit}
            {...(missing > 0
              ? { onClick: () => showNoticeToast('还不能提交', `还差 ${missing} 个词没写`) }
              : { submit: send })}
            disabled={screen.isTakeoverLoading}
            // Empty words keep the key focusable: its press says what is still missing.
            aria-disabled={missing > 0 || undefined}
          >
            提交加赛答案
          </Button>
        </DecryptoFooter>
      }
    >
      <ol role="list" className="decrypto-clue-fields">
        {guesses.map((word, index) => (
          <li className="decrypto-clue-field" key={index}>
            <label htmlFor={`${fieldId}-${index}`}>
              <span className="decrypto-number-badge" data-team={opponent}>
                {index + 1}
              </span>
              <span className="decrypto-clue-field-word">
                {DECRYPTO_TEAM_NAMES[opponent]} {index + 1} 号词 · 以前：
                {pastClues[index + 1]?.join('、') || '暂无'}
              </span>
            </label>
            <TextField
              id={`${fieldId}-${index}`}
              maxLength={WORD_MAX_LENGTH}
              value={word}
              placeholder="写出这个词"
              data-testid={TESTIDS.decryptoTiebreakInput(index)}
              onChange={(event) => setGuesses(withItem(guesses, index, event.target.value))}
            />
          </li>
        ))}
      </ol>
    </DecryptoTaskFrame>
  );
}

function JudgeMark({ correct }: { readonly correct: boolean }) {
  return (
    <span className="decrypto-mark" data-tone={correct ? 'right' : 'wrong'}>
      {correct ? '✓ 对' : '✕ 错'}
    </span>
  );
}

export function DecryptoTiebreakJudge({
  screen,
  game,
  team,
  task,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
}) {
  const [correct, setCorrect] = useState<Four<boolean>>([false, false, false, false]);
  const target = otherTeam(team);
  const guesses = game.tiebreakGuesses[team];
  const words = game.keywords?.[target];
  const step = team === 'blue' ? 1 : 2;
  const count = correct.filter(Boolean).length;
  const judge = commandSubmitKey(
    DECRYPTO_ACTION_KEYS.tiebreakJudge(team),
    '提交加赛判定',
    (actionKey) =>
      screen.submit(
        '提交加赛判定',
        { type: 'decrypto.tiebreak.judge', team, correct: [...correct] },
        { actionKey },
      ),
  );
  return (
    <DecryptoTaskFrame
      task={task}
      footer={
        <DecryptoFooter note="点一个词就在对和错之间切换">
          <Button
            fullWidth
            size="lg"
            data-testid={TESTIDS.decryptoSubmitJudgement}
            submit={judge}
            disabled={guesses === null}
          >
            完成第 {step} 步（判对 {count} 个）
          </Button>
        </DecryptoFooter>
      }
    >
      {/* The marks edit what the judgement key sends: frozen while any command runs. */}
      <DraftFieldset legend="加赛判定">
        <ol
          role="list"
          className="decrypto-judge-list"
          aria-label={`${DECRYPTO_TEAM_NAMES[team]}的加赛答案`}
        >
          {(guesses ?? ['', '', '', '']).map((guess, index) => (
            <li key={index}>
              <Pressable
                pressFeedback="face"
                fullWidth
                aria-pressed={correct[index]}
                aria-label={`${index + 1} 号：猜「${guess}」，正确词「${words?.[index] ?? ''}」，${
                  correct[index] ? '判为对' : '判为错'
                }`}
                data-testid={TESTIDS.decryptoJudgement(index)}
                onClick={() => setCorrect(withItem(correct, index, !correct[index]))}
              >
                <span className="decrypto-judge-row" data-team={target}>
                  <span className="decrypto-number-badge" data-team={target}>
                    {index + 1}
                  </span>
                  <span className="decrypto-judge-words">
                    <strong>{guess}</strong>
                    <span>正确词：{words?.[index] ?? ''}</span>
                  </span>
                  <JudgeMark correct={correct[index] === true} />
                </span>
              </Pressable>
            </li>
          ))}
        </ol>
      </DraftFieldset>
    </DecryptoTaskFrame>
  );
}

function PublicTeamAnswers({
  game,
  team,
}: {
  readonly game: DecryptoGame;
  readonly team: DecryptoTeam;
}) {
  const target = otherTeam(team);
  const guesses = game.tiebreakGuesses[team];
  const judgement = game.tiebreakJudgements[team];
  return (
    <article className="decrypto-team-result" data-team={team}>
      <header className="decrypto-team-result-head">
        <h3>
          {DECRYPTO_TEAM_NAMES[team]}猜{DECRYPTO_TEAM_NAMES[target]}
        </h3>
        {judgement !== null && (
          <span className="decrypto-mark" data-tone="neutral">
            判对 {judgement.filter(Boolean).length} 个
          </span>
        )}
      </header>
      <ol role="list" className="decrypto-judge-list">
        {(guesses ?? ['', '', '', '']).map((guess, index) => (
          <li key={index}>
            <span className="decrypto-judge-row" data-static>
              <span className="decrypto-number-badge" data-team={target}>
                {index + 1}
              </span>
              <span className="decrypto-judge-words">
                <strong>{guess}</strong>
                <span>正确词：{game.keywords?.[target][index] ?? ''}</span>
              </span>
              {judgement !== null && <JudgeMark correct={judgement[index] ?? false} />}
            </span>
          </li>
        ))}
      </ol>
    </article>
  );
}

/** Everyone but the acting host watches the public judging here. */
export function DecryptoTiebreakPublic({
  game,
  task,
}: {
  readonly game: DecryptoGame;
  readonly task: DecryptoTask;
}) {
  return (
    <DecryptoTaskFrame task={task} footer={null}>
      <div className="decrypto-results" data-testid={TESTIDS.decryptoPublicJudgement}>
        <PublicTeamAnswers game={game} team="blue" />
        <PublicTeamAnswers game={game} team="purple" />
      </div>
    </DecryptoTaskFrame>
  );
}
