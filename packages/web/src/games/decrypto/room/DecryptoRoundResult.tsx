/**
 * Step 4: the staged reveal and the round result. Each team's answers appear as the engine
 * reveals them, marked right or wrong with the point they scored; the host then starts the
 * next round from the one primary key.
 */

import {
  type DecryptoCode,
  type DecryptoGame,
  type DecryptoTeam,
  isDecryptoResultRevealed,
} from '@game-judge/game-engine/games/decrypto/public';

import { Button } from '@/components/Button';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';

import {
  DECRYPTO_TEAM_NAMES,
  type DecryptoTask,
  otherTeam,
  sameDecryptoCode,
} from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoCodeDisplay } from './DecryptoCodeDisplay';
import { DecryptoFold } from './DecryptoReference';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

function Mark({
  tone,
  children,
}: {
  readonly tone: 'right' | 'wrong' | 'neutral';
  readonly children: string;
}) {
  return (
    <span className="decrypto-mark" data-tone={tone}>
      {children}
    </span>
  );
}

function AnswerLine({
  label,
  code,
  testId,
  isLatest,
}: {
  readonly label: string;
  readonly code: DecryptoCode | null;
  readonly testId: string;
  readonly isLatest: boolean;
}) {
  return (
    <div className="decrypto-answer" data-latest={isLatest || undefined}>
      <span className="decrypto-answer-label">{label}</span>
      {code === null ? (
        <span className="decrypto-answer-pending">待揭晓</span>
      ) : (
        <DecryptoCodeDisplay code={code} label={label} animated={isLatest} testId={testId} />
      )}
    </div>
  );
}

function TeamResult({ game, team }: { readonly game: DecryptoGame; readonly team: DecryptoTeam }) {
  const opponent = otherTeam(team);
  const codeVisible = isDecryptoResultRevealed(game, team, 'code');
  const decodeVisible = isDecryptoResultRevealed(game, team, 'decode');
  const interceptVisible = game.round > 1 && isDecryptoResultRevealed(game, team, 'intercept');
  const isRevealing = game.step === 'reveal' && game.activeTeam === team;
  const code = codeVisible ? game.codes[team] : null;
  const decode = decodeVisible ? game.decoded[team] : null;
  const intercept = interceptVisible ? game.intercepted[opponent] : null;
  const clues = game.clues[team];
  const decodedRight = sameDecryptoCode(decode, code);
  const wasIntercepted = sameDecryptoCode(intercept, code);
  return (
    <article className="decrypto-team-result" data-team={team}>
      <header className="decrypto-team-result-head">
        <h3>{DECRYPTO_TEAM_NAMES[team]}</h3>
        {code !== null && decode !== null && (
          <Mark tone={decodedRight ? 'right' : 'wrong'}>
            {decodedRight ? '✓ 解对' : '✕ 误解 +1'}
          </Mark>
        )}
        {code !== null && game.round > 1 && intercept !== null && (
          <Mark tone={wasIntercepted ? 'wrong' : 'neutral'}>
            {wasIntercepted
              ? `✕ 被${DECRYPTO_TEAM_NAMES[opponent]}拦截 +1`
              : `${DECRYPTO_TEAM_NAMES[opponent]}没拦到`}
          </Mark>
        )}
      </header>
      <div className="decrypto-answers">
        {game.round > 1 && (
          <AnswerLine
            label={`${DECRYPTO_TEAM_NAMES[opponent]}拦截`}
            code={intercept}
            testId={TESTIDS.decryptoRevealedAnswer(team, 'intercept')}
            isLatest={isRevealing && !decodeVisible}
          />
        )}
        <AnswerLine
          label={`${DECRYPTO_TEAM_NAMES[team]}解码`}
          code={decode}
          testId={TESTIDS.decryptoRevealedAnswer(team, 'decode')}
          isLatest={isRevealing && decodeVisible && !codeVisible}
        />
        <AnswerLine
          label="正确密码"
          code={code}
          testId={TESTIDS.decryptoRevealedAnswer(team, 'code')}
          isLatest={isRevealing && codeVisible}
        />
      </div>
      {code !== null && clues !== null && (
        <DecryptoFold summary="看每条线索的对错">
          <ol role="list" className="decrypto-clue-check-list">
            {clues.map((clue, index) => {
              const right = decode?.[index] === code[index];
              return (
                <li key={index}>
                  <span>
                    第 {index + 1} 条 <strong>{clue}</strong>
                  </span>
                  <span>
                    猜 {decode?.[index] ?? '—'} · 正确 {code[index]}
                  </span>
                  <Mark tone={right ? 'right' : 'wrong'}>{right ? '✓ 对' : '✕ 错'}</Mark>
                </li>
              );
            })}
          </ol>
        </DecryptoFold>
      )}
    </article>
  );
}

export function DecryptoRoundResult({
  screen,
  game,
  task,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly task: DecryptoTask;
}) {
  const canContinue = task.work.kind === 'result' && task.work.canContinue;
  return (
    <DecryptoTaskFrame
      task={task}
      footer={
        canContinue ? (
          <DecryptoFooter note="你是房主，大家看完后点这里">
            <Button
              fullWidth
              size="lg"
              data-testid={TESTIDS.decryptoContinue}
              submit={commandSubmitKey(
                DECRYPTO_ACTION_KEYS.roundContinue,
                '进入下一轮',
                (actionKey) =>
                  screen.submit(
                    '进入下一轮',
                    { type: 'decrypto.reveal.continue', gameSequence: screen.state.gameSequence },
                    { actionKey },
                  ),
              )}
            >
              进入第 {game.round + 1} 轮
            </Button>
          </DecryptoFooter>
        ) : null
      }
    >
      <div className="decrypto-results" aria-live="polite" aria-relevant="additions text">
        <TeamResult game={game} team="blue" />
        <TeamResult game={game} team="purple" />
      </div>
    </DecryptoTaskFrame>
  );
}
