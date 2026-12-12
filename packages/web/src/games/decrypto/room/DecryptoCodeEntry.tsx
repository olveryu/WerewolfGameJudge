/**
 * Steps 2 and 3: three clue cells over a row of large 1–4 number keys. Tap a cell, then a key;
 * the answer jumps to the next empty cell. A used number is unavailable until its cell is tapped
 * again, which clears it. Under each key: our word (decoding) or the opponent's past clues for
 * that number (intercepting).
 */

import {
  DECRYPTO_CODES,
  type DecryptoGame,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { Pressable } from '@/components/Pressable';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { DECRYPTO_TEAM_NAMES, type DecryptoTask } from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoReference, pastCluesByNumber } from './DecryptoReference';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

type Choices = readonly [number | null, number | null, number | null];

const EMPTY_CHOICES: Choices = [null, null, null];

function withChoice(choices: Choices, index: number, value: number | null): Choices {
  return [
    index === 0 ? value : choices[0],
    index === 1 ? value : choices[1],
    index === 2 ? value : choices[2],
  ];
}

/** The next empty cell after `from`, wrapping; `from` itself when every other cell is filled. */
function nextEmptyCell(choices: Choices, from: number): number {
  for (let offset = 1; offset <= 3; offset++) {
    const index = (from + offset) % 3;
    if (choices[index] === null) return index;
  }
  return from;
}

export function DecryptoCodeEntry({
  screen,
  game,
  kind,
  team,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly kind: 'decode' | 'intercept';
  /** The team whose clues are being answered: our team decoding, the opponent intercepting. */
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh, shown under the task card. */
  readonly notice: ReactNode;
}) {
  const [choices, setChoices] = useState<Choices>(EMPTY_CHOICES);
  const [active, setActive] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  const reasonId = useId();
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([null, null, null]);
  const clues = game.clues[team];
  const myTeam = screen.viewModel.myTeam;
  const pastClues = pastCluesByNumber(game.history[team]);
  const keyCaption = (number: number): string => {
    if (kind === 'decode') return game.keywords?.[team][number - 1] ?? '';
    const past = pastClues[number] ?? [];
    return past.length === 0 ? '—' : past.slice(-2).join('、');
  };
  const missing = choices.filter((choice) => choice === null).length;
  const send = commandSubmitKey(DECRYPTO_ACTION_KEYS.guess(kind), '提交解码', (actionKey) => {
    const [first, second, third] = choices;
    if (first === null || second === null || third === null)
      throw new Error('[FAIL-FAST] Decrypto guess sent with an empty cell');
    return screen.submit(
      kind === 'decode' ? '提交解码' : '提交拦截',
      {
        type: 'decrypto.guess.submit',
        gameSequence: screen.state.gameSequence,
        round: game.round,
        kind,
        guess: [first, second, third],
      },
      { controlledSeat: screen.controlledSeat, actionKey, durable: true },
    );
  });
  const opponent = myTeam === null ? null : myTeam === 'blue' ? 'purple' : 'blue';
  const opponentSubmission =
    opponent === null ? null : (screen.state.submissions?.[opponent] ?? null);
  const opponentNote =
    opponent === null || opponentSubmission === null
      ? null
      : `${DECRYPTO_TEAM_NAMES[opponent]}：${
          opponentSubmission.decode && opponentSubmission.intercept
            ? '已交齐'
            : opponentSubmission.decode
              ? '解码已交，拦截待交'
              : '还没交'
        }`;

  const pressCell = (index: number) => {
    const current = choices[index];
    setActive(index);
    if (current === null) {
      setAnnouncement(`第 ${index + 1} 条：请按号码键`);
      return;
    }
    setChoices(withChoice(choices, index, null));
    setAnnouncement(`第 ${index + 1} 条已清空，${current} 号可以再选`);
  };
  const pressKey = (number: number) => {
    const usedAt = choices.indexOf(number);
    if (usedAt >= 0) {
      const reason = `${number} 号已用于第 ${usedAt + 1} 条；点那一格可清空重选`;
      setAnnouncement(reason);
      showNoticeToast('这个号码已用过', reason);
      return;
    }
    const updated = withChoice(choices, active, number);
    const next = nextEmptyCell(updated, active);
    setChoices(updated);
    setActive(next);
    setAnnouncement(
      updated[next] === null
        ? `第 ${active + 1} 条选了 ${number} 号，接着选第 ${next + 1} 条`
        : `第 ${active + 1} 条选了 ${number} 号，三条都选好了`,
    );
    cellRefs.current[next]?.focus();
  };
  const submitLabel =
    kind === 'intercept' ? '完成拦截' : game.round === 1 ? '提交解码' : '完成解码，去拦截';
  return (
    <DecryptoTaskFrame
      task={task}
      notice={notice}
      footer={
        <DecryptoFooter
          note={['全队只交一次，谁先交算谁的', kind === 'intercept' ? opponentNote : null]
            .filter((part) => part !== null)
            .join(' · ')}
        >
          <Button
            fullWidth
            size="lg"
            data-testid={TESTIDS.decryptoSubmitGuess(kind)}
            {...(missing > 0
              ? { onClick: () => showNoticeToast('还不能提交', `还差 ${missing} 条没选号码`) }
              : { submit: send })}
            disabled={screen.isTakeoverLoading}
            // Empty cells keep the key focusable: its press says what is still missing.
            aria-disabled={missing > 0 || undefined}
          >
            {submitLabel}
          </Button>
        </DecryptoFooter>
      }
    >
      {/* The cells and number keys edit what the guess key sends: frozen while any command runs. */}
      <DraftFieldset legend="本轮猜号">
        <ol
          role="list"
          className="decrypto-cells"
          aria-label={`${DECRYPTO_TEAM_NAMES[team]}本轮线索`}
        >
          {(clues ?? ['', '', '']).map((clue, index) => {
            const choice = choices[index] ?? null;
            return (
              <li className="decrypto-cell-row" key={index}>
                <span className="decrypto-cell-clue">
                  <span className="decrypto-cell-order">第 {index + 1} 条</span>
                  <strong>{clue}</strong>
                </span>
                <Pressable
                  pressFeedback="face"
                  ref={(element) => {
                    cellRefs.current[index] = element;
                  }}
                  aria-current={active === index ? 'true' : undefined}
                  aria-label={`第 ${index + 1} 条线索 ${clue}：${
                    choice === null ? '未选，按号码键填入' : `已选 ${choice} 号，点按清空重选`
                  }`}
                  data-testid={TESTIDS.decryptoGuessDigit(kind, index)}
                  onClick={() => pressCell(index)}
                >
                  <span className="decrypto-cell" data-team={team} data-filled={choice !== null}>
                    {choice ?? '?'}
                  </span>
                </Pressable>
              </li>
            );
          })}
        </ol>
        <div className="decrypto-keys" role="group" aria-label="号码键">
          {DECRYPTO_CODES.map((number) => {
            const usedAt = choices.indexOf(number);
            const caption = keyCaption(number);
            return (
              <Pressable
                key={number}
                pressFeedback="face"
                fullWidth
                aria-disabled={usedAt >= 0 || undefined}
                aria-label={
                  kind === 'decode'
                    ? `${number} 号 ${caption}`
                    : `${number} 号，以前：${caption === '—' ? '暂无' : caption}`
                }
                aria-describedby={usedAt >= 0 ? `${reasonId}-${number}` : undefined}
                data-testid={TESTIDS.decryptoNumberOption(number)}
                onClick={() => pressKey(number)}
              >
                <span className="decrypto-key" data-team={team} data-used={usedAt >= 0}>
                  <span className="decrypto-key-number">{number}</span>
                  <span className="decrypto-key-caption">{caption}</span>
                  {usedAt >= 0 && (
                    <span id={`${reasonId}-${number}`} className="visually-hidden">
                      已用于第 {usedAt + 1} 条
                    </span>
                  )}
                </span>
              </Pressable>
            );
          })}
        </div>
      </DraftFieldset>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      <DecryptoReference
        label={kind === 'decode' ? '我方以往线索' : `${DECRYPTO_TEAM_NAMES[team]}以往线索`}
        entries={game.history[team]}
      />
    </DecryptoTaskFrame>
  );
}
