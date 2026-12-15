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
import { Disclosure } from '@/components/Disclosure';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';
import { TESTIDS } from '@/testids';
import IconCheckmarkCircle from '~icons/ion/checkmark-circle';
import IconCloseCircle from '~icons/ion/close-circle';

import {
  DECRYPTO_TEAM_NAMES,
  DECRYPTO_TEAM_TONES,
  type DecryptoTask,
  otherTeam,
  sameDecryptoCode,
} from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoCodeDisplay } from './DecryptoCodeDisplay';
import { DecryptoFooter, DecryptoTaskFrame } from './DecryptoTaskFrame';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

const DIGIT_INDEXES = [0, 1, 2] as const;

function Mark({
  tone,
  children,
}: {
  readonly tone: 'right' | 'wrong' | 'neutral';
  readonly children: string;
}) {
  return (
    <span className="decrypto-mark" data-tone={tone}>
      {tone === 'right' && <IconCheckmarkCircle aria-hidden />}
      {tone === 'wrong' && <IconCloseCircle aria-hidden />}
      {children}
    </span>
  );
}

function AnswerLine({
  label,
  code,
  wrong = null,
  testId,
  isLatest,
}: {
  readonly label: string;
  readonly code: DecryptoCode | null;
  readonly wrong?: readonly [boolean, boolean, boolean] | null;
  readonly testId: string;
  readonly isLatest: boolean;
}) {
  return (
    <div className="decrypto-answer" data-latest={isLatest || undefined}>
      <span className="decrypto-answer-label">{label}</span>
      <DecryptoCodeDisplay
        code={code}
        label={label}
        animated={isLatest}
        wrong={wrong}
        testId={code === null ? undefined : testId}
      />
    </div>
  );
}

/** Per digit, whether the decode missed the code (only once both are out). */
function missedDigits(
  decode: DecryptoCode | null,
  code: DecryptoCode | null,
): readonly [boolean, boolean, boolean] | null {
  if (decode === null || code === null) return null;
  return [decode[0] !== code[0], decode[1] !== code[1], decode[2] !== code[2]];
}

/** Which card the staged reveal is on: the revealing card leads, a card still to come waits. */
function revealState(game: DecryptoGame, team: DecryptoTeam): 'active' | 'dim' | null {
  if (game.step !== 'reveal') return null;
  if (game.activeTeam === team) return 'active';
  return isDecryptoResultRevealed(game, team, 'code') ? null : 'dim';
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
  const decodedRight = sameDecryptoCode(decode, code);
  const wasIntercepted = sameDecryptoCode(intercept, code);
  const reveal = revealState(game, team);
  return (
    <article
      className="decrypto-team-result"
      data-team={team}
      data-active={reveal === 'active' || undefined}
      data-dim={reveal === 'dim' || undefined}
    >
      <header className="decrypto-team-result-head">
        <PlacedHeading className="decrypto-team-result-title">
          {DECRYPTO_TEAM_NAMES[team]}
        </PlacedHeading>
        {reveal === 'active' && (
          <span className="decrypto-reveal-state" data-live>
            揭晓中
          </span>
        )}
        {reveal === 'dim' && <span className="decrypto-reveal-state">稍后</span>}
        {code !== null && decode !== null && (
          <Mark tone={decodedRight ? 'right' : 'wrong'}>{decodedRight ? '解对' : '误解 +1'}</Mark>
        )}
        {code !== null && game.round > 1 && intercept !== null && (
          <Mark tone={wasIntercepted ? 'wrong' : 'neutral'}>
            {wasIntercepted
              ? `被${DECRYPTO_TEAM_NAMES[opponent]}拦截 +1`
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
          wrong={missedDigits(decode, code)}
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
      {code !== null && <ClueCheck game={game} team={team} code={code} decode={decode} />}
    </article>
  );
}

/** 「看每条线索对错」: per clue, the guess against the code. */
function ClueCheck({
  game,
  team,
  code,
  decode,
}: {
  readonly game: DecryptoGame;
  readonly team: DecryptoTeam;
  readonly code: DecryptoCode;
  readonly decode: DecryptoCode | null;
}) {
  const clues = game.clues[team];
  // The reveal opens the code only after the decode, and both teams' clues are public by then.
  if (clues === null || decode === null)
    throw new Error(
      `[FAIL-FAST] Decrypto ${team} code revealed without its ` +
        `${clues === null ? 'clues' : 'decode'} (round ${game.round}, revealIndex ${game.revealIndex})`,
    );
  return (
    <Disclosure
      variant="link"
      label="看每条线索对错"
      defaultOpen={false}
      tone={DECRYPTO_TEAM_TONES[team]}
    >
      <ol role="list" className="decrypto-clue-check-list">
        {DIGIT_INDEXES.map((index) => {
          const right = decode[index] === code[index];
          return (
            <li key={index}>
              <span>
                第 {index + 1} 条 <strong>{clues[index]}</strong>
              </span>
              <span>
                猜 {decode[index]} · 正确 {code[index]}
              </span>
              <Mark tone={right ? 'right' : 'wrong'}>{right ? '对' : '错'}</Mark>
            </li>
          );
        })}
      </ol>
    </Disclosure>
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
  const { work } = task;
  if (work.kind !== 'reveal' && work.kind !== 'result')
    throw new Error(`[FAIL-FAST] Decrypto round result rendered for ${work.kind}`);
  const footer =
    work.kind === 'reveal' ? null : work.canContinue ? (
      <DecryptoFooter note={null}>
        <Button
          fullWidth
          size="lg"
          data-testid={TESTIDS.decryptoContinue}
          submit={commandSubmitKey(DECRYPTO_ACTION_KEYS.roundContinue, '进入下一轮', (actionKey) =>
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
    ) : (
      <DecryptoFooter note={work.waitingLine}>{null}</DecryptoFooter>
    );
  return (
    <DecryptoTaskFrame task={task} scroll="body" footer={footer}>
      <NestedHeadings>
        <div className="decrypto-results" aria-live="polite" aria-relevant="additions text">
          <TeamResult game={game} team="blue" />
          <TeamResult game={game} team="purple" />
        </div>
      </NestedHeadings>
    </DecryptoTaskFrame>
  );
}
