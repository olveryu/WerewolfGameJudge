/**
 * Steps 2 and 3: three clue slots over the past-clue board, whose column heads are the 1–4 number
 * keys. Tap a slot, then a key; the answer jumps to the next empty slot. A used number is
 * unavailable until its slot is tapped again, which clears it. Decoding reads our own board (heads
 * carry our words); intercepting reads the opponent's (numbers only).
 */

import type { DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { DraftFieldset } from '@/components/DraftFieldset';
import { InkIcon } from '@/components/InkIcon';
import { Pressable } from '@/components/Pressable';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { decryptoCluesByNumber } from '../model/decryptoNotes';
import {
  DECRYPTO_TEAM_NAMES,
  type DecryptoCodeNumber,
  type DecryptoTask,
} from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoNoteSection } from './DecryptoNoteBoard';
import type { DecryptoPlayingView } from './decryptoPlayingView';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

type Choices = readonly [number | null, number | null, number | null];

const EMPTY_CHOICES: Choices = [null, null, null];
const SLOT_INDEXES = [0, 1, 2] as const;
type SlotIndex = (typeof SLOT_INDEXES)[number];

function withChoice(choices: Choices, index: SlotIndex, value: number | null): Choices {
  return [
    index === 0 ? value : choices[0],
    index === 1 ? value : choices[1],
    index === 2 ? value : choices[2],
  ];
}

/** The next empty slot after `from`, wrapping; `from` itself when every other slot is filled. */
function nextEmptyCell(choices: Choices, from: SlotIndex): SlotIndex {
  const after = SLOT_INDEXES.slice(from + 1);
  const before = SLOT_INDEXES.slice(0, from);
  return [...after, ...before].find((index) => choices[index] === null) ?? from;
}

export function DecryptoCodeEntry({
  screen,
  view,
  kind,
  team,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly view: DecryptoPlayingView;
  readonly kind: 'decode' | 'intercept';
  /** The team whose clues are being answered: our team decoding, the opponent intercepting. */
  readonly team: DecryptoTeam;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh, shown under the task head. */
  readonly notice: ReactNode;
}) {
  const [choices, setChoices] = useState<Choices>(EMPTY_CHOICES);
  const [active, setActive] = useState<SlotIndex>(0);
  const [announcement, setAnnouncement] = useState('');
  const boardId = useId();
  const cellRefs = useRef<
    [HTMLButtonElement | null, HTMLButtonElement | null, HTMLButtonElement | null]
  >([null, null, null]);
  const { game } = view;
  const clues = game.clues[team];
  // The guess step starts once both teams have handed in their clues, shown to every viewer.
  if (clues === null)
    throw new Error(`[FAIL-FAST] Decrypto ${kind} without ${team} clues (round ${game.round})`);
  const pastClues = decryptoCluesByNumber(game.history[team]);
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

  const pressCell = (index: SlotIndex) => {
    const current = choices[index];
    setActive(index);
    if (current === null) {
      setAnnouncement(`第 ${index + 1} 条：请按号码键`);
      return;
    }
    setChoices(withChoice(choices, index, null));
    setAnnouncement(`第 ${index + 1} 条已清空，${current} 号可以再选`);
  };
  const pressKey = (number: DecryptoCodeNumber) => {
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
    const cell = cellRefs.current[next];
    if (cell === null) throw new Error(`[FAIL-FAST] Decrypto guess slot ${next} is not mounted`);
    cell.focus();
  };
  const submitLabel =
    kind === 'intercept' ? '完成拦截' : game.round === 1 ? '提交解码' : '完成解码，去拦截';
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
      {/* The slots edit what the guess key sends: frozen while any command runs. */}
      <DraftFieldset legend="本轮猜号">
        <ol
          role="list"
          className="decrypto-cells"
          data-team={team}
          aria-label={`${DECRYPTO_TEAM_NAMES[team]}本轮线索`}
        >
          {SLOT_INDEXES.map((index) => {
            const clue = clues[index];
            const choice = choices[index];
            return (
              <li className="decrypto-cell-row" key={index}>
                <span className="decrypto-cell-clue">
                  <span className="decrypto-cell-order" aria-hidden>
                    第 {index + 1} 条
                  </span>
                  <strong>{clue}</strong>
                </span>
                <InkIcon name="next" className="decrypto-arrow" />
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
      </DraftFieldset>
      <DecryptoNoteSection
        viewer={{ game, keywords: view.keywords, myTeam: screen.viewModel.myTeam }}
        team={team}
        clues={pastClues}
        heads={{
          kind: 'keys',
          usedAt: (number) => {
            const usedAt = choices.indexOf(number);
            return usedAt >= 0 ? usedAt : null;
          },
          onPress: pressKey,
        }}
        idPrefix={boardId}
      />
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
    </DecryptoTaskFrame>
  );
}
