/**
 * Decrypto's stage: team setup and word preparation, then the step wizard. One derivation
 * (`deriveDecryptoTask`) decides the screen; this file only routes it to its work surface.
 */

import {
  DECRYPTO_TEAMS,
  type DecryptoGame,
  type DecryptoKeywords,
  type DecryptoTeam,
} from '@game-judge/game-engine/games/decrypto/public';
import { type ReactNode, useId, useState } from 'react';

import eye from '@/assets/journal/eye.webp';
import lock from '@/assets/journal/lock.webp';
import quill from '@/assets/journal/quill.webp';
import speech from '@/assets/journal/speech.webp';
import { Button } from '@/components/Button';
import { InkWash } from '@/components/InkWash';
import { NestedHeadings, PlacedHeading } from '@/components/SectionHeading';
import { gameGuideCover } from '@/features/navigation/model/gameBoxArt';
import { RoomWorkspaceBanner } from '@/features/room/components/RoomBanner';
import type { RoomStageHudRenderer } from '@/features/room/components/RoomStageHud';
import { RoomStagePanel } from '@/features/room/components/RoomStagePanel';
import { taskSubmit, useMountedTasks, useStageTask } from '@/features/room/hooks/useRoomTasks';
import { TESTIDS } from '@/testids';

import { decryptoCluesByNumber } from '../model/decryptoNotes';
import {
  DECRYPTO_TEAM_NAMES,
  type DecryptoTask,
  type DecryptoTaskWork,
  deriveDecryptoTask,
  otherTeam,
} from '../model/decryptoTask';
import { DecryptoClueEntry } from './DecryptoClueEntry';
import { DecryptoCodeEntry } from './DecryptoCodeEntry';
import { DecryptoBattle } from './DecryptoHudTeams';
import {
  DecryptoNoteSection,
  type DecryptoNoteViewer,
  DecryptoSpectatorNotes,
  useNoteDrawer,
} from './DecryptoNoteBoard';
import { type DecryptoPlayingView, requireDecryptoPlayingView } from './decryptoPlayingView';
import { createDecryptoRoomSummarySettings } from './decryptoRoomAdapter';
import { DecryptoRoundResult } from './DecryptoRoundResult';
import { DecryptoScoreTable } from './DecryptoScoreTable';
import { DECRYPTO_STAGE_MAX_WIDTH, DecryptoTaskFrame } from './DecryptoTaskFrame';
import { DecryptoStatusStrip } from './DecryptoTeamCard';
import { DecryptoTeamSetup } from './DecryptoTeamSetup';
import {
  DecryptoTiebreakJudge,
  DecryptoTiebreakPublic,
  DecryptoTiebreakSubmit,
} from './DecryptoTiebreak';
import type { DecryptoRoomScreenState } from './hooks/useDecryptoRoomState';

/** Word preparation: a status line; the host's restart lives in the room menu (`createDecryptoHostTools`). */
function Preparing() {
  return (
    <div className="decrypto-preparing">
      <RoomStagePanel>
        <div className="decrypto-preparing-body">
          <PlacedHeading>正在准备双方词卡</PlacedHeading>
        </div>
      </RoomStagePanel>
    </div>
  );
}

/**
 * A waiting screen. A player sees both teams' progress and the own team's record board (with
 * the words); a spectator sees the record board of the team it picked.
 */
function Waiting({
  screen,
  view,
  task,
  notice,
  face,
  onFaceChange,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly view: DecryptoPlayingView;
  readonly task: DecryptoTask;
  readonly notice: ReactNode;
  /** The spectator's picked team, kept by `GameStage` across steps. */
  readonly face: DecryptoTeam;
  readonly onFaceChange: (team: DecryptoTeam) => void;
}) {
  const boardId = useId();
  const team = screen.viewModel.myTeam;
  const boardTeam = team && view.game.step === 'tiebreakSubmit' ? otherTeam(team) : team;
  const waitingArt =
    team === null
      ? eye
      : view.game.step === 'encrypt' && !view.submissions[team].clues
        ? quill
        : view.game.step === 'guess' && view.encryptors[team] === screen.effectiveSeat
          ? lock
          : speech;
  const viewer: DecryptoNoteViewer = { game: view.game, keywords: view.keywords, myTeam: team };
  return (
    <DecryptoTaskFrame
      task={task}
      scroll="board"
      footer={null}
      notice={notice}
      waitingArt={waitingArt}
    >
      <InkWash src={gameGuideCover('decrypto')} className="decrypto-landscape" />
      <DecryptoStatusStrip view={view} roster={screen.state.roster} />
      {boardTeam === null ? (
        <DecryptoSpectatorNotes
          viewer={viewer}
          face={face}
          onFaceChange={onFaceChange}
          idPrefix={boardId}
        />
      ) : (
        <DecryptoNoteSection
          viewer={viewer}
          team={boardTeam}
          clues={decryptoCluesByNumber(view.game.history[boardTeam])}
          heads={{ kind: 'labels' }}
          idPrefix={boardId}
        />
      )}
    </DecryptoTaskFrame>
  );
}

function takeoverSeatNumber(screen: DecryptoRoomScreenState) {
  if (screen.controlledSeat === null)
    throw new Error('[FAIL-FAST] Missing controlled seat for private read');
  return screen.controlledSeat + 1;
}

function TakeoverStatus({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  return (
    <div className="decrypto-takeover" data-testid={TESTIDS.decryptoStage}>
      <InkWash src={gameGuideCover('decrypto')} className="decrypto-landscape" />
      <InkWash src={screen.hasTakeoverError ? lock : speech} className="decrypto-takeover-art" />
      {screen.hasTakeoverError ? (
        <div className="decrypto-preparing-body">
          <p role="alert">无法读取 {takeoverSeatNumber(screen)} 号位的最新信息</p>
          <Button fullWidth size="lg" onClick={screen.retryTakeover}>
            重试
          </Button>
        </div>
      ) : (
        <p role="status">正在读取 {takeoverSeatNumber(screen)} 号位的游戏信息…</p>
      )}
    </div>
  );
}

/** One line above a kept surface when refreshing the controlled seat failed. */
function TakeoverRetry({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  return (
    <div className="decrypto-takeover-retry" role="alert">
      <p>无法读取 {takeoverSeatNumber(screen)} 号位的最新信息，请重试。</p>
      <Button variant="secondary" size="sm" onClick={screen.retryTakeover}>
        重试
      </Button>
    </div>
  );
}

/** One team's four public words in number order. */
function DecryptoKeywordGrid({
  team,
  words,
}: {
  readonly team: DecryptoTeam;
  readonly words: DecryptoKeywords;
}) {
  const labelId = useId();
  return (
    <div className="decrypto-ended-team-words" data-team={team}>
      <span className="decrypto-ended-team-label" id={labelId}>
        {DECRYPTO_TEAM_NAMES[team]}
        <span className="visually-hidden">关键词</span>
      </span>
      <ol role="list" className="decrypto-keyword-grid" aria-labelledby={labelId}>
        {words.map((word, index) => (
          <li key={index} className="decrypto-keyword-cell">
            <span className="decrypto-ended-number" aria-hidden>
              {index + 1}
            </span>
            <span className="visually-hidden">{index + 1} 号</span>
            <strong data-testid={TESTIDS.decryptoEndedKeyword(team, index)}>{word}</strong>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Ended({
  config,
  view,
  task,
  gameSequence,
}: {
  readonly view: DecryptoPlayingView;
  readonly task: DecryptoTask;
  readonly gameSequence: number;
  readonly config: DecryptoRoomScreenState['state']['config'];
}) {
  if (task.work.kind !== 'ended')
    throw new Error(`[FAIL-FAST] Decrypto ended screen rendered for ${task.work.kind}`);
  const { winner } = task.work;
  return (
    <div
      className="decrypto-stage"
      data-testid={TESTIDS.decryptoStage}
      role="group"
      aria-label="解码战舞台"
    >
      <div className="decrypto-ended">
        <InkWash src={gameGuideCover('decrypto')} className="decrypto-landscape" />
        <RoomWorkspaceBanner
          gameType="decrypto"
          title="解码战"
          playerCount={config.numberOfPlayers}
          settings={createDecryptoRoomSummarySettings(config)}
        >
          <div className="room-banner-copy decrypto-ended-card" data-tint={winner ?? undefined}>
            <span className="decrypto-role">解码战 · 第 {gameSequence} 局</span>
            <PlacedHeading
              className="decrypto-ended-headline"
              data-testid={TESTIDS.decryptoOutcome}
            >
              {task.sentence}
            </PlacedHeading>
          </div>
        </RoomWorkspaceBanner>
        <div className="decrypto-ended-facts">
          {task.work.facts.map(([label, value]) => (
            <span key={label}>
              {label !== '判定' && label !== '轮次' && label}
              <span>{value}</span>
            </span>
          ))}
        </div>
        <DecryptoScoreTable game={view.game} />
        <NestedHeadings>
          <div className="decrypto-ended-words">
            <PlacedHeading className="decrypto-ended-words-title">
              <InkWash src={lock} className="decrypto-pen" />
              两队关键词
            </PlacedHeading>
            {DECRYPTO_TEAMS.map((team) => (
              <DecryptoKeywordGrid key={team} team={team} words={view.keywords[team]} />
            ))}
          </div>
        </NestedHeadings>
      </div>
    </div>
  );
}

/** Surfaces that need the controlled seat's private view before they can render. */
function workCommand(work: DecryptoTaskWork) {
  switch (work.kind) {
    case 'clues':
      return 'decrypto.clues.submit';
    case 'decode':
    case 'intercept':
      return 'decrypto.guess.submit';
    case 'tiebreakSubmit':
      return 'decrypto.tiebreak.submit';
    case 'tiebreakJudge':
      return 'decrypto.tiebreak.judge';
    case 'result':
      return work.canContinue ? 'decrypto.reveal.continue' : null;
    default:
      return null;
  }
}

function needsPrivateView(work: DecryptoTaskWork): boolean {
  return (
    work.kind === 'clues' ||
    work.kind === 'decode' ||
    work.kind === 'intercept' ||
    work.kind === 'tiebreakSubmit' ||
    work.kind === 'waiting'
  );
}

function GameStage({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  // A spectator's picked team outlives each step's surface (this stage is keyed per game and seat).
  const [face, setFace] = useState<DecryptoTeam>('blue');
  const view = requireDecryptoPlayingView(screen.state, screen.viewModel.game);
  const task = deriveDecryptoTask({
    game: view.game,
    submissions: view.submissions,
    encryptors: view.encryptors,
    isEnded: screen.state.phase.kind === 'ended',
    myTeam: screen.viewModel.myTeam,
    seat: screen.effectiveSeat,
    // Continuing and judging are host commands, whichever seat the host is answering for.
    isHost: screen.isHost,
  });
  const { work } = task;
  const command = workCommand(work);
  const tasks = useStageTask(
    screen,
    `${screen.state.gameSequence}:${view.game.round}:${work.kind}:${'team' in work ? work.team : ''}`,
    command && !(screen.isTakeoverMissing && needsPrivateView(work)) ? 'ready' : null,
    command ? [command] : [],
    work.kind === 'result' || work.kind === 'tiebreakJudge',
  );
  useMountedTasks(tasks);
  if (screen.isTakeoverMissing && needsPrivateView(work)) return <TakeoverStatus screen={screen} />;
  // A failed refresh keeps the last view (and any half-written answer) on screen, with a retry
  // line inside the frame; only the notice prop changes, so the surface is never remounted.
  const notice =
    screen.hasTakeoverError && needsPrivateView(work) ? <TakeoverRetry screen={screen} /> : null;
  return (
    <GameSurface
      screen={{ ...screen, submit: taskSubmit(screen.submit, tasks) }}
      view={view}
      task={task}
      notice={notice}
      face={face}
      onFaceChange={setFace}
    />
  );
}

function GameSurface({
  screen,
  view,
  task,
  notice,
  face,
  onFaceChange,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly view: DecryptoPlayingView;
  readonly task: DecryptoTask;
  /** The retry line of a failed takeover refresh; only the private-view surfaces carry it. */
  readonly notice: ReactNode;
  readonly face: DecryptoTeam;
  readonly onFaceChange: (team: DecryptoTeam) => void;
}) {
  const { work } = task;
  const { game } = view;
  // Each surface is keyed by its round and kind so a finished step never leaks its local picks.
  const key = `${game.round}:${work.kind}`;
  switch (work.kind) {
    case 'clues':
      return (
        <DecryptoClueEntry
          key={key}
          screen={screen}
          view={view}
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
          view={view}
          kind={work.kind}
          team={work.team}
          task={task}
          notice={notice}
        />
      );
    case 'reveal':
    case 'result':
      return (
        <DecryptoRoundResult
          screen={screen}
          game={game}
          task={{ ...task, role: { label: `第 ${game.round} 轮 · 揭晓`, team: null } }}
        />
      );
    case 'tiebreakSubmit':
      return (
        <DecryptoTiebreakSubmit
          screen={screen}
          view={view}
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
          view={view}
          team={work.team}
          task={task}
        />
      );
    case 'tiebreakPublic':
      return <DecryptoTiebreakPublic view={view} task={task} />;
    case 'ended':
      return (
        <Ended
          config={screen.state.config}
          view={view}
          task={task}
          gameSequence={screen.state.gameSequence}
        />
      );
    case 'waiting':
      return (
        <Waiting
          screen={screen}
          view={view}
          task={task}
          notice={notice}
          face={face}
          onFaceChange={onFaceChange}
        />
      );
  }
}

/**
 * The one shell around every phase (the scope root of the game's classes): `hud`, when given, sits
 * over the stage. The UI gallery's stage-HUD page renders the HUD in it too.
 */
export function DecryptoStageShell({
  hud,
  children,
}: {
  readonly hud: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <div
      className="decrypto-stage-shell"
      style={{ '--decrypto-stage-max-width': `${DECRYPTO_STAGE_MAX_WIDTH}px` }}
    >
      {hud !== null && <div className="decrypto-stage-hud">{hud}</div>}
      {children}
    </div>
  );
}

function BattleSummary({ screen }: { readonly screen: DecryptoRoomScreenState }) {
  const { game, keywords } = requireDecryptoPlayingView(screen.state, screen.viewModel.game);
  const { myTeam } = screen.viewModel;
  const notes = useNoteDrawer({ game, keywords, myTeam }, myTeam ?? 'blue', useId());
  return (
    <>
      <DecryptoBattle game={game} myTeam={myTeam} onRecords={notes.available ? notes.open : null} />
      {notes.element}
    </>
  );
}

/**
 * Every phase in `DecryptoStageShell`. The HUD renders here, once, so a step change never rebuilds
 * it; `renderHud` is absent in the workspace layout.
 */
export function DecryptoStage({
  screen,
  renderHud,
}: {
  readonly screen: DecryptoRoomScreenState;
  readonly renderHud?: RoomStageHudRenderer;
}) {
  const phase = screen.state.phase;
  const game: DecryptoGame | null = screen.viewModel.game;
  return (
    <DecryptoStageShell
      hud={
        renderHud !== undefined && game !== null
          ? // Embedded HUD (RoomShell): the shell's HUD padding is its spacing. Neutral tone: the
            // per-step team colour lives inside GameStage.
            renderHud(
              <BattleSummary
                key={`${screen.state.gameSequence}:${screen.effectiveSeat}`}
                screen={screen}
              />,
              'neutral',
            )
          : null
      }
    >
      {phase.kind === 'teams' ? (
        <DecryptoTeamSetup screen={screen} />
      ) : phase.kind === 'preparing' ? (
        <Preparing />
      ) : game === null ? null : (
        <GameStage key={`${screen.state.gameSequence}:${screen.effectiveSeat}`} screen={screen} />
      )}
    </DecryptoStageShell>
  );
}
