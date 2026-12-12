/** Step 1 for the encryptor: three clue fields in code order, each beside its word. */

import type { DecryptoGame, DecryptoTeam } from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import { showNoticeToast } from '@/utils/alertPresets';

import type { DecryptoTask } from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoCodeDisplay } from './DecryptoCodeDisplay';
import { DecryptoReference } from './DecryptoReference';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

const CLUE_MAX_LENGTH = 60;

export function DecryptoClueEntry({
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
  const [clues, setClues] = useState<readonly [string, string, string]>(['', '', '']);
  const inputId = useId();
  const missing = clues.filter((clue) => clue.trim() === '').length;
  const code = game.codes[team];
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
      notice={notice}
      hasTextInput
      footer={
        <DecryptoFooter
          note={missing > 0 ? `还差 ${missing} 条 · 提交后锁定，不能再改` : '提交后锁定，不能再改'}
        >
          <Button
            fullWidth
            size="lg"
            data-testid={TESTIDS.decryptoSubmitClues}
            {...(missing > 0
              ? { onClick: () => showNoticeToast('还不能提交', `还差 ${missing} 条提示没写`) }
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
      <div className="decrypto-code-line">
        <span>本轮密码</span>
        <DecryptoCodeDisplay code={code} label="本轮密码" testId={TESTIDS.decryptoPrivateCode} />
      </div>
      <ol role="list" className="decrypto-clue-fields">
        {code.map((number, index) => (
          <li className="decrypto-clue-field" key={index}>
            <label htmlFor={`${inputId}-${index}`}>
              <span className="decrypto-number-badge" data-team={team}>
                {number}
              </span>
              <span className="decrypto-clue-field-word">
                第 {index + 1} 条 · {game.keywords?.[team][number - 1] ?? ''}
              </span>
            </label>
            <TextField
              id={`${inputId}-${index}`}
              data-testid={TESTIDS.decryptoClueInput(index)}
              value={clues[index]}
              maxLength={CLUE_MAX_LENGTH}
              placeholder="写提示"
              enterKeyHint={index === 2 ? 'done' : 'next'}
              onChange={(event) => {
                const value = event.target.value;
                setClues((current) => [
                  index === 0 ? value : current[0],
                  index === 1 ? value : current[1],
                  index === 2 ? value : current[2],
                ]);
              }}
            />
          </li>
        ))}
      </ol>
      <DecryptoReference label="我方以往线索" entries={game.history[team]} />
    </DecryptoTaskFrame>
  );
}
