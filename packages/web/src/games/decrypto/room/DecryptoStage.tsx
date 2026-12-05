/**
 * Decrypto's stage: team setup and word preparation, then the step wizard. One derivation
 * (`deriveDecryptoTask`) decides the screen; this file only routes it to its work surface.
 */

import type { DecryptoGame } from '@game-judge/game-engine/games/decrypto/public';
import type { ReactNode } from 'react';

import { Button } from '@/components/Button';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';
import { confirmAction } from '@/features/room/confirm';
import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import { TESTIDS } from '@/testids';

import {
  DECRYPTO_TEAM_NAMES,
  type DecryptoTask,
  type DecryptoTaskWork,
  deriveDecryptoTask,
} from '../model/decryptoTask';
import { DECRYPTO_ACTION_KEYS } from './decryptoActionKeys';
import { DecryptoClueEntry } from './DecryptoClueEntry';
import { DecryptoCodeEntry } from './DecryptoCodeEntry';
import { DecryptoKeywordStrip, DecryptoReference } from './DecryptoReference';
import { DecryptoRoundResult } from './DecryptoRoundResult';
import { DecryptoTaskFrame } from './DecryptoTaskFrame';
import { DecryptoTeamSetup } from './DecryptoTeamSetup';
import {
  DecryptoTiebreakJudge,
  DecryptoTiebreakPublic,
  DecryptoTiebreakSubmit,
} from './DecryptoTiebreak';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

function Preparing({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  const abort = commandKeyPress(screen, DECRYPTO_ACTION_KEYS.restart, () =>
    screen.submit(
      '中止本局',
      { type: 'decrypto.game.restart', gameSequence: screen.state.gameSequence, wasEnded: false },
      { actionKey: DECRYPTO_ACTION_KEYS.restart },
    ),
  );
  return (
    <div className="decrypto-preparing">
      <RoomStagePanel>
        <div className="decrypto-preparing-body">
          <h2>正在准备双方词卡</h2>
          {screen.isHost && (
            <Button
              variant="danger-outline"
              loading={abort.loading}
              disabled={abort.disabled}
              onClick={() =>
                confirmAction({
                  label: '中止本局？',
                  body: '将保留座位和配置并返回准备，本局不计完成。',
                  tone: 'danger',
                  confirmText: '中止本局',
                  onConfirm: abort.onClick,
                })
              }
            >
              中止本局
            </Button>
          )}
        </div>
      </RoomStagePanel>
    </div>
  );
}

/** A waiting screen: our words to think with, and our past clues. */
function Waiting({
  screen,
  game,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly task: DecryptoTask;
  readonly notice: ReactNode;
}) {
  const team = screen.viewModel.myTeam;
  return (
    <DecryptoTaskFrame task={task} footer={null} notice={notice}>
      {team !== null && game.keywords !== null && (
        <>
          <DecryptoKeywordStrip words={game.keywords[team]} isLoading={false} />
          <DecryptoReference label="我方以往线索" entries={game.history[team]} />
        </>
      )}
    </DecryptoTaskFrame>
  );
}

function TakeoverStatus({
  screen,
  task,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly task: DecryptoTask;
}) {
  return (
    <DecryptoTaskFrame task={task} footer={null}>
      {screen.hasTakeoverError ? (
        <div className="decrypto-preparing-body">
          <p role="alert">无法读取接管席位的游戏信息。</p>
          <Button variant="secondary" onClick={screen.retryTakeover}>
            重试
          </Button>
        </div>
      ) : (
        <p role="status">正在读取接管席位的游戏信息…</p>
      )}
    </DecryptoTaskFrame>
  );
}

/** One line above a kept surface when refreshing the controlled seat failed. */
function TakeoverRetry({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  return (
    <div className="decrypto-takeover-retry" role="alert">
      <p>无法读取接管席位的最新信息，请重试。</p>
      <Button variant="secondary" onClick={screen.retryTakeover}>
        重试
      </Button>
    </div>
  );
}

function Ended({ game, task }: { readonly game: DecryptoGame; readonly task: DecryptoTask }) {
  return (
    <section className="decrypto-stage" data-testid={TESTIDS.decryptoStage} aria-label="解码战舞台">
      <div className="decrypto-ended">
        <div className="decrypto-ended-card" data-tint={task.tint ?? undefined}>
          <p className="decrypto-task-eyebrow" data-testid={TESTIDS.decryptoHeading}>
            {task.eyebrow}
          </p>
          <h2 className="decrypto-ended-headline" data-testid={TESTIDS.decryptoOutcome}>
            {task.sentence}
          </h2>
          {task.hint !== null && <p className="decrypto-task-hint">{task.hint}</p>}
        </div>
        {game.keywords !== null && (
          <RoomStagePanel>
            <div className="decrypto-ended-words">
              <h3>两队关键词（结束后公开）</h3>
              {(['blue', 'purple'] as const).map((team) => (
                <p key={team}>
                  <strong data-team={team}>{DECRYPTO_TEAM_NAMES[team]}</strong>
                  <span>
                    {game.keywords?.[team].map((word, index) => `${index + 1} ${word}`).join(' · ')}
                  </span>
                </p>
              ))}
            </div>
          </RoomStagePanel>
        )}
      </div>
    </section>
  );
}

/** Surfaces that need the controlled seat's private view before they can render. */
function needsPrivateView(work: DecryptoTaskWork): boolean {
  return (
    work.kind === 'clues' ||
    work.kind === 'decode' ||
    work.kind === 'intercept' ||
    work.kind === 'tiebreakSubmit' ||
    work.kind === 'waiting'
  );
}

function GameStage({
  screen,
  game,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
}) {
  const task = deriveDecryptoTask({
    game,
    submissions: screen.state.submissions,
    isEnded: screen.state.phase.kind === 'ended',
    myTeam: screen.viewModel.myTeam,
    seat: screen.effectiveSeat,
    // Continuing and judging are host commands, whichever seat the host is answering for.
    isHost: screen.isHost,
  });
  const { work } = task;
  if (screen.isTakeoverMissing && needsPrivateView(work))
    return <TakeoverStatus screen={screen} task={task} />;
  // A failed refresh keeps the last view (and any half-written answer) on screen, with a retry
  // line inside the frame; only the notice prop changes, so the surface is never remounted.
  const notice =
    screen.hasTakeoverError && needsPrivateView(work) ? <TakeoverRetry screen={screen} /> : null;
  return <GameSurface screen={screen} game={game} task={task} notice={notice} />;
}

function GameSurface({
  screen,
  game,
  task,
  notice,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly game: DecryptoGame;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh; only the private-view surfaces carry it. */
  readonly notice: ReactNode;
}) {
  const { work } = task;
  // Each surface is keyed by its round and kind so a finished step never leaks its local picks.
  const key = `${game.round}:${work.kind}`;
  switch (work.kind) {
    case 'clues':
      return (
        <DecryptoClueEntry
          key={key}
          screen={screen}
          game={game}
          team={work.team}
          task={task}
          notice={notice}
        />
      );
    case 'decode':
    case 'intercept':
      return (
        <DecryptoCodeEntry
          key={key}
          screen={screen}
          game={game}
          kind={work.kind}
          team={work.team}
          task={task}
          notice={notice}
        />
      );
    case 'reveal':
    case 'result':
      return <DecryptoRoundResult screen={screen} game={game} task={task} />;
    case 'tiebreakSubmit':
      return (
        <DecryptoTiebreakSubmit
          screen={screen}
          game={game}
          team={work.team}
          task={task}
          notice={notice}
        />
      );
    case 'tiebreakJudge':
      return (
        <DecryptoTiebreakJudge
          key={work.team}
          screen={screen}
          game={game}
          team={work.team}
          task={task}
        />
      );
    case 'tiebreakPublic':
      return <DecryptoTiebreakPublic game={game} task={task} />;
    case 'ended':
      return <Ended game={game} task={task} />;
    case 'waiting':
      return <Waiting screen={screen} game={game} task={task} notice={notice} />;
  }
}

/** Routes the room phase: setup, preparation, then the step wizard and the end. */
export function DecryptoStage({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  if (screen.state.phase.kind === 'teams') return <DecryptoTeamSetup screen={screen} />;
  if (screen.state.phase.kind === 'preparing') return <Preparing screen={screen} />;
  const game = screen.viewModel.game;
  if (game === null) return null;
  return (
    <GameStage
      key={`${screen.state.gameSequence}:${screen.effectiveSeat}`}
      screen={screen}
      game={game}
    />
  );
}
