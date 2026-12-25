/** Step 1 for the encryptor: one compact row per code digit, then our past clues on the board. */

import { DECRYPTO_CODES, type DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import { decryptoCluesByNumber } from '../model/decryptoNotes';
import { decryptoKeywordFor, type DecryptoTask, toCodeNumber } from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { type DecryptoClueCardModel, DecryptoClueCards } from './DecryptoClueCards';
import { decryptoNoteColumnRef, DecryptoNoteSection } from './DecryptoNoteBoard';
import type { DecryptoPlayingView } from './decryptoPlayingView';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

type Clues = readonly [string, string, string];

const CLUE_INDEXES = [0, 1, 2] as const;

function withClue(clues: Clues, index: number, value: string): Clues {
  return [
    index === 0 ? value : clues[0],
    index === 1 ? value : clues[1],
    index === 2 ? value : clues[2],
  ];
}

export function DecryptoClueEntry({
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
  const [clues, setClues] = useState<Clues>(['', '', '']);
  const [showMissing, setShowMissing] = useState(false);
  const inputId = useId();
  const boardId = useId();
  const { game } = view;
  const missing = clues.filter((clue) => clue.trim() === '').length;
  const code = game.codes[team].map((digit) => toCodeNumber(digit, game.round));
  const pastClues = decryptoCluesByNumber(game.history[team]);
  const cards: DecryptoClueCardModel[] = CLUE_INDEXES.map((index) => {
    const number = toCodeNumber(game.codes[team][index], game.round);
    return {
      kind: 'clue',
      number,
      word: decryptoKeywordFor(view.keywords[team], number),
      team,
      index,
      inputId: `${inputId}-${index}`,
      value: clues[index],
      pastCluesId: decryptoNoteColumnRef(pastClues, boardId, number),
    };
  });
  const send = commandSubmitKey(DECRYPTO_ACTION_KEYS.cluesSubmit, '提交线索', (actionKey) =>
    screen.submit(
      '提交线索',
      {
        type: 'decrypto.clues.submit',
        gameSequence: screen.state.gameSequence,
        round: game.round,
        clues: [clues[0], clues[1], clues[2]],
      },
      { controlledSeat: screen.controlledSeat, actionKey, durable: true },
    ),
  );
  return (
    <DecryptoTaskFrame
      task={task}
      code={code}
      notice={notice}
      scroll="board"
      footer={
        <DecryptoFooter
          note={missing > 0 ? `还差 ${missing} 条 · 提交后锁定，不能再改` : '提交后锁定，不能再改'}
        >
          <Button
            fullWidth
            size="lg"
            data-testid={TESTIDS.decryptoSubmitClues}
            {...(missing > 0
              ? {
                  onClick: () => {
                    setShowMissing(true);
                    showNoticeToast('还不能提交', `还差 ${missing} 条提示没写`);
                  },
                }
              : { submit: send })}
            disabled={screen.isTakeoverLoading}
            // Missing clues keep the key focusable: its press says what is still missing.
            aria-disabled={missing > 0 || undefined}
          >
            提交线索
          </Button>
        </DecryptoFooter>
      }
    >
      <DecryptoClueCards
        cards={cards}
        showMissing={showMissing}
        pastClues={pastClues}
        onChange={(index, value) => setClues((current) => withClue(current, index, value))}
      />
      <DecryptoNoteSection
        viewer={{ game, keywords: view.keywords, myTeam: screen.viewModel.myTeam }}
        team={team}
        clues={pastClues}
        heads={{ kind: 'labels' }}
        idle={DECRYPTO_CODES.filter((number) => !code.includes(number))}
        idPrefix={boardId}
      />
    </DecryptoTaskFrame>
  );
}
