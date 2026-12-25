/**
 * The one card group of typed answers: the encryptor's three clues (rows) and the tiebreak's four
 * word guesses (with each number's history). Each card is a compact row — number tile, the word for a clue card,
 * the field. While the keyboard is up only the card being written is drawn, followed by that
 * number's past clues in one row and a switcher for the other cards; the fields stay in DOM order
 * and focusable throughout, so focus order never moves.
 */

import type { DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';
import { type KeyboardEvent, useRef, useState } from 'react';

import { FieldShortcut } from '@/components/FieldShortcut';
import { TextField } from '@/components/TextField';
import { useRoomTaskKeyboard } from '@/features/room/components/RoomTaskFrame';
import { TESTIDS } from '@/testids';

import type { DecryptoCluesByNumber } from '../model/decryptoNotes';
import { DECRYPTO_TEAM_NAMES, type DecryptoCodeNumber } from '../model/decryptoTask';
import { DecryptoPastClueStrip } from './DecryptoNoteBoard';

/** The longest clue or tiebreak guess a field accepts. */
const CLUE_FIELD_MAX_LENGTH = 60;

/**
 * One card. `team` is the team whose word the card is about: the own team for a clue card, the
 * other team for a tiebreak card (its tile and stripe wear that team's colour). `pastCluesId` is
 * the id of this number's column on the screen's note board, null in round 1 (no lists).
 */
export type DecryptoClueCardModel =
  | {
      readonly kind: 'clue';
      readonly number: DecryptoCodeNumber;
      readonly word: string;
      readonly team: DecryptoTeam;
      readonly index: number;
      readonly inputId: string;
      readonly value: string;
      readonly pastCluesId: string | null;
    }
  | {
      readonly kind: 'tiebreak';
      readonly number: DecryptoCodeNumber;
      readonly team: DecryptoTeam;
      readonly index: number;
      readonly inputId: string;
      readonly value: string;
      readonly pastCluesId: string | null;
    };

/** Everything that differs by card kind, in one place. */
function describeClueCard(card: DecryptoClueCardModel) {
  const written = card.value === '' ? '未写' : card.value;
  if (card.kind === 'clue') {
    return {
      line: card.word,
      fieldLabel: `${card.number} 号 ${card.word}`,
      description: card.pastCluesId,
      placeholder: '写一个提示',
      testId: TESTIDS.decryptoClueInput(card.index),
      switchText: `${card.word} · ${written}`,
    };
  }
  return {
    line: null,
    fieldLabel: `${DECRYPTO_TEAM_NAMES[card.team]} ${card.number} 号词`,
    description: card.pastCluesId,
    placeholder: '猜一个词',
    testId: TESTIDS.decryptoTiebreakInput(card.index),
    switchText: written,
  };
}

/** Enter outside IME composition (Safari's composition-ending Enter still reports keyCode 229). */
function isPlainEnter(event: KeyboardEvent<HTMLInputElement>): boolean {
  return event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229;
}

function DecryptoClueCard({
  card,
  history,
  invalid,
  isLast,
  inputRef,
  onFocus,
  onEnter,
  onChange,
}: {
  readonly card: DecryptoClueCardModel;
  readonly history: DecryptoCluesByNumber[DecryptoCodeNumber];
  readonly invalid: boolean;
  readonly isLast: boolean;
  readonly inputRef: (element: HTMLInputElement | null) => void;
  readonly onFocus: () => void;
  readonly onEnter: (field: HTMLInputElement) => void;
  readonly onChange: (value: string) => void;
}) {
  const text = describeClueCard(card);
  return (
    <label className="decrypto-clue-card" data-kind={card.kind} data-team={card.team}>
      <span
        className="decrypto-num-tile"
        data-team={card.team}
        aria-hidden
        data-testid={card.kind === 'clue' ? TESTIDS.decryptoClueNumber(card.index) : undefined}
      >
        {card.number}
      </span>
      {text.line !== null && <span className="decrypto-clue-line">{text.line}</span>}
      {card.kind === 'tiebreak' && (
        <span className="decrypto-extra-history" id={card.pastCluesId ?? undefined}>
          <small>以往线索</small>
          {history.map(({ clue }) => clue).join(' · ') || '—'}
        </span>
      )}
      <span className="decrypto-clue-input">
        <TextField
          ref={inputRef}
          id={card.inputId}
          data-testid={text.testId}
          aria-label={text.fieldLabel}
          aria-describedby={text.description ?? undefined}
          value={card.value}
          maxLength={CLUE_FIELD_MAX_LENGTH}
          invalid={invalid}
          placeholder={invalid ? '还差这一条' : text.placeholder}
          enterKeyHint={isLast ? 'done' : 'next'}
          onFocus={onFocus}
          onKeyDown={(event) => {
            if (!isPlainEnter(event)) return;
            event.preventDefault();
            onEnter(event.currentTarget);
          }}
          onChange={(event) => onChange(event.target.value)}
        />
      </span>
    </label>
  );
}

/**
 * @param pastClues The board's derivation for the team the cards are about; the keyboard row reads it.
 */
export function DecryptoClueCards({
  cards,
  showMissing = false,
  pastClues,
  onChange,
}: {
  readonly cards: readonly DecryptoClueCardModel[];
  readonly showMissing?: boolean;
  readonly pastClues: DecryptoCluesByNumber;
  readonly onChange: (index: number, value: string) => void;
}) {
  const isKeyboardOpen = useRoomTaskKeyboard();
  const [focusedIndex, setFocusedIndex] = useState(0);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const focused = cards[focusedIndex];
  if (focused === undefined)
    throw new Error(`[FAIL-FAST] Decrypto clue card ${focusedIndex} of ${cards.length}`);
  const enter = (index: number, field: HTMLInputElement) => {
    if (index === cards.length - 1) {
      // The last field's Enter only closes the keyboard; submitting stays on the primary key.
      field.blur();
      return;
    }
    const next = inputs.current[index + 1];
    if (next === null || next === undefined)
      throw new Error(`[FAIL-FAST] Decrypto clue field ${index + 1} is not mounted`);
    next.focus();
  };
  return (
    <>
      <ol className="decrypto-clue-cards" data-kind={focused.kind}>
        {cards.map((card, index) => (
          <li
            key={card.number}
            className={isKeyboardOpen && index !== focusedIndex ? 'visually-hidden' : undefined}
          >
            <DecryptoClueCard
              card={card}
              history={pastClues[card.number]}
              invalid={showMissing && card.value.trim() === ''}
              isLast={index === cards.length - 1}
              inputRef={(element) => {
                inputs.current[index] = element;
              }}
              onFocus={() => setFocusedIndex(index)}
              onEnter={(field) => enter(index, field)}
              onChange={(value) => onChange(index, value)}
            />
          </li>
        ))}
      </ol>
      <DecryptoPastClueStrip clues={pastClues[focused.number]} />
      <div className="decrypto-clue-switcher" aria-hidden>
        {cards.map((card, index) =>
          index === focusedIndex ? null : (
            <span key={card.number} className="decrypto-clue-switch">
              <FieldShortcut htmlFor={card.inputId}>
                <span className="decrypto-clue-switch-face">
                  <span className="decrypto-num-tile" data-size="xs" data-team={card.team}>
                    {card.number}
                  </span>
                  <span
                    className="decrypto-clue-switch-text"
                    data-empty={card.value === '' || undefined}
                  >
                    {describeClueCard(card).switchText}
                  </span>
                </span>
              </FieldShortcut>
            </span>
          ),
        )}
      </div>
    </>
  );
}
