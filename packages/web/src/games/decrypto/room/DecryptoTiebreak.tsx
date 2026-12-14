/**
 * The tiebreak: each team writes the opponent's four words once, then the host marks them in
 * public. During judging every viewer sees both teams' real words and guesses (the projection
 * opens them); only the host has the judge key.
 */

import {
  DECRYPTO_CODES,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { Pressable } from '@/components/Pressable';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';
import IconCloseCircle from '~icons/ion/close-circle';

import { decryptoCluesByNumber } from '../model/decryptoNotes';
import {
  DECRYPTO_TEAM_NAMES,
  decryptoKeywordFor,
  type DecryptoTask,
  otherTeam,
} from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { type DecryptoClueCardModel, DecryptoClueCards } from './DecryptoClueCards';
import { decryptoNoteColumnRef, DecryptoNoteSection } from './DecryptoNoteBoard';
import type { DecryptoPlayingView } from './decryptoPlayingView';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

type Four<T> = readonly [T, T, T, T];

const WORD_INDEXES = [0, 1, 2, 3] as const;

function withItem<T>(items: Four<T>, index: number, value: T): Four<T> {
  return [
    index === 0 ? value : items[0],
    index === 1 ? value : items[1],
    index === 2 ? value : items[2],
    index === 3 ? value : items[3],
  ];
}

/** Both teams' tiebreak guesses are in by judging time, and the projection opens them to all. */
function requireGuesses(game: DecryptoGame, team: DecryptoTeam): Four<string> {
  const guesses = game.tiebreakGuesses[team];
  if (guesses === null)
    throw new Error(`[FAIL-FAST] Decrypto tiebreak judging without ${team} guesses`);
  return guesses;
}

export function DecryptoTiebreakSubmit({
  screen,
  view,
  team,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly view: DecryptoPlayingView;
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh, shown under the task head. */
  readonly notice: ReactNode;
}) {
  const [guesses, setGuesses] = useState<Four<string>>(['', '', '', '']);
  const fieldId = useId();
  const boardId = useId();
  const { game } = view;
  const opponent = otherTeam(team);
  const pastClues = decryptoCluesByNumber(game.history[opponent]);
  const missing = guesses.filter((word) => word.trim() === '').length;
  const cards: DecryptoClueCardModel[] = WORD_INDEXES.map((index) => ({
    kind: 'tiebreak',
    number: DECRYPTO_CODES[index],
    team: opponent,
    index,
    inputId: `${fieldId}-${index}`,
    value: guesses[index],
    pastCluesId: decryptoNoteColumnRef(pastClues, boardId, DECRYPTO_CODES[index]),
  }));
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
      scroll="board"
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
      <DecryptoClueCards
        cards={cards}
        layout="grid"
        pastClues={pastClues}
        onChange={(index, value) => setGuesses((current) => withItem(current, index, value))}
      />
      <DecryptoNoteSection
        viewer={{ game, keywords: view.keywords, myTeam: screen.viewModel.myTeam }}
        team={opponent}
        clues={pastClues}
        heads={{ kind: 'labels' }}
        idPrefix={boardId}
      />
    </DecryptoTaskFrame>
  );
}

function JudgeMark({ correct }: { readonly correct: boolean }) {
  return (
    <span className="decrypto-mark" data-tone={correct ? 'right' : 'wrong'}>
      {correct ? <IconCheckmarkCircle aria-hidden /> : <IconCloseCircle aria-hidden />}
      {correct ? '对' : '错'}
    </span>
  );
}

export function DecryptoTiebreakJudge({
  screen,
  view,
  team,
  task,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly view: DecryptoPlayingView;
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
}) {
  const [correct, setCorrect] = useState<Four<boolean>>([false, false, false, false]);
  const target = otherTeam(team);
  const guesses = requireGuesses(view.game, team);
  const words = view.keywords[target];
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
      scroll="body"
      footer={
        <DecryptoFooter note="点一个词就在对和错之间切换">
          <Button fullWidth size="lg" data-testid={TESTIDS.decryptoSubmitJudgement} submit={judge}>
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
          {WORD_INDEXES.map((index) => {
            const word = decryptoKeywordFor(words, DECRYPTO_CODES[index]);
            return (
              <li key={index}>
                <Pressable
                  pressFeedback="face"
                  fullWidth
                  aria-pressed={correct[index]}
                  aria-label={`${index + 1} 号：猜「${guesses[index]}」，正确词「${word}」，${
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
                      <strong>{guesses[index]}</strong>
                      <span>正确词：{word}</span>
                    </span>
                    <JudgeMark correct={correct[index]} />
                  </span>
                </Pressable>
              </li>
            );
          })}
        </ol>
      </DraftFieldset>
    </DecryptoTaskFrame>
  );
}

function PublicTeamAnswers({
  view,
  team,
  judging,
}: {
  readonly view: DecryptoPlayingView;
  readonly team: DecryptoTeam;
  /** The team whose guesses the host is judging now. */
  readonly judging: DecryptoTeam;
}) {
  const { game } = view;
  const target = otherTeam(team);
  const guesses = requireGuesses(game, team);
  const judgement = game.tiebreakJudgements[team];
  return (
    <article
      className="decrypto-team-result"
      data-team={team}
      data-active={team === judging || undefined}
      data-dim={team !== judging || undefined}
    >
      <header className="decrypto-team-result-head">
        <PlacedHeading className="decrypto-team-result-title">
          {DECRYPTO_TEAM_NAMES[team]}猜{DECRYPTO_TEAM_NAMES[target]}
        </PlacedHeading>
        {judgement !== null && (
          <span className="decrypto-mark" data-tone="neutral">
            判对 {judgement.filter(Boolean).length} 个
          </span>
        )}
      </header>
      <ol role="list" className="decrypto-judge-list">
        {WORD_INDEXES.map((index) => {
          const mark = judgement === null ? null : judgement[index];
          if (mark === undefined)
            throw new Error(`[FAIL-FAST] Decrypto ${team} tiebreak judgement ${index} missing`);
          return (
            <li key={index}>
              <span className="decrypto-judge-row" data-static>
                <span className="decrypto-number-badge" data-team={target}>
                  {index + 1}
                </span>
                <span className="decrypto-judge-words">
                  <strong>{guesses[index]}</strong>
                  <span>
                    正确词：{decryptoKeywordFor(view.keywords[target], DECRYPTO_CODES[index])}
                  </span>
                </span>
                {mark !== null && <JudgeMark correct={mark} />}
              </span>
            </li>
          );
        })}
      </ol>
    </article>
  );
}

/** Everyone but the acting host watches the public judging here. */
export function DecryptoTiebreakPublic({
  view,
  task,
}: {
  readonly view: DecryptoPlayingView;
  readonly task: DecryptoTask;
}) {
  if (task.work.kind !== 'tiebreakPublic')
    throw new Error(`[FAIL-FAST] Decrypto public judging rendered for ${task.work.kind}`);
  const judging = task.work.team;
  return (
    <DecryptoTaskFrame task={task} scroll="body" footer={null}>
      <NestedHeadings>
        <div className="decrypto-results" data-testid={TESTIDS.decryptoPublicJudgement}>
          <PublicTeamAnswers view={view} team="blue" judging={judging} />
          <PublicTeamAnswers view={view} team="purple" judging={judging} />
        </div>
      </NestedHeadings>
    </DecryptoTaskFrame>
  );
}
