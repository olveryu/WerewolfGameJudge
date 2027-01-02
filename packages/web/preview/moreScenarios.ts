import {
  AVALON_STATE_CODEC,
  avalonEngine,
  type AvalonState,
  getAvalonNightParticipants,
} from '@game-judge/game-engine/games/avalon/public';
import {
  DECRYPTO_STATE_CODEC,
  decryptoEngine,
} from '@game-judge/game-engine/games/decrypto/public';
import {
  DRAWGUESS_STATE_CODEC,
  drawGuessEngine,
} from '@game-judge/game-engine/games/drawguess/public';
import { FIB_STATE_CODEC, fibEngine } from '@game-judge/game-engine/games/fibking/public';
import {
  getPictionaryRelayStepCount,
  PICTIONARY_STATE_CODEC,
  pictionaryEngine,
} from '@game-judge/game-engine/games/pictionary/public';
import {
  SPOTMATCH_STATE_CODEC,
  spotmatchEngine,
} from '@game-judge/game-engine/games/spotmatch/public';
import {
  UNDERCOVER_STATE_CODEC,
  undercoverEngine,
} from '@game-judge/game-engine/games/undercover/public';

import { buildAvalonTestState, playAvalonTestGame } from '@/test-utils/avalonState';
import {
  buildDecryptoStateForPhase,
  decryptoRevealCommand,
  submitDecryptoTestClues,
  submitDecryptoTestGuesses,
} from '@/test-utils/decryptoState';
import {
  buildDrawGuessTestState,
  playDrawGuessDrawing,
  playDrawGuessTestGame,
  playDrawGuessTestRoundEnd,
  playDrawGuessWordSelect,
} from '@/test-utils/drawguessState';
import { playFibkingTestRound } from '@/test-utils/fibkingState';
import {
  buildPictionaryTestState,
  PICTIONARY_TEST_PLAYER_NAMES,
  playPictionaryTestRound,
} from '@/test-utils/pictionaryState';
import {
  buildSpotmatchTestLobby,
  endSpotmatchTestGame,
  startSpotmatchTestGame,
} from '@/test-utils/spotmatchState';
import { playUndercoverTestRound } from '@/test-utils/undercoverState';

import { replaySampleReference } from './drawing';
import { enginePreview } from './enginePreview';

const wordStages = [
  ['lobby', '等待开局'],
  ['preparing', '准备题目'],
  ['preparationFailed', '准备失败'],
  ['viewing', '查看身份'],
  ['ongoing', '游戏中'],
  ['ended', '结算'],
] as const;
const wordGames = [
  enginePreview(
    fibEngine,
    FIB_STATE_CODEC,
    wordStages.map(([id, label]) => ({ id, label, build: () => playFibkingTestRound(id) })),
    (state) => ({ stage: state.phase }),
  ),
  enginePreview(
    undercoverEngine,
    UNDERCOVER_STATE_CODEC,
    wordStages.map(([id, label]) => ({ id, label, build: () => playUndercoverTestRound(id) })),
    (state) => ({ stage: state.phase }),
  ),
];
function timedStage(game: string, phase: { kind: string; deadlineAt?: number | null }) {
  return {
    stage: phase.kind,
    timer:
      phase.deadlineAt == null
        ? undefined
        : { at: phase.deadlineAt, command: { type: `${game}.phase.settleExpired` } },
  };
}
function avalonActorScene(id: 'night' | 'lady' | 'assassin', label: string) {
  let fixture: AvalonState | undefined;
  const build = () => (fixture ??= playAvalonTestGame(id));
  function actorSeat() {
    const { phase, roles } = build();
    if (phase.kind === 'lady') return phase.holderSeat;
    if (phase.kind === 'night' && phase.steps.current) {
      const [seat] = getAvalonNightParticipants(roles, phase.steps.current.stepId);
      if (seat !== undefined) return seat;
    }
    if (phase.kind === 'assassin') {
      const seat = Object.entries(roles).find(([, role]) => role === 'assassin')?.[0];
      if (seat !== undefined) return Number(seat);
    }
    throw new Error(`Avalon ${id}: missing actor`);
  }
  return { id, label, build, actorSeat };
}

const avalon = enginePreview(
  avalonEngine,
  AVALON_STATE_CODEC,
  [
    { id: 'lobby', label: '等待开局', build: () => buildAvalonTestState() },
    { id: 'viewing', label: '查看身份', build: () => playAvalonTestGame('viewing') },
    avalonActorScene('night', '夜晚互认'),
    { id: 'nominate', label: '提名', build: () => playAvalonTestGame(0) },
    { id: 'vote', label: '组队投票', build: () => playAvalonTestGame(0, 0, 'vote') },
    { id: 'voteResult', label: '投票结果', build: () => playAvalonTestGame('voteResult') },
    { id: 'quest', label: '执行任务', build: () => playAvalonTestGame(0, 0, 'quest') },
    { id: 'questResult', label: '任务结果', build: () => playAvalonTestGame('questResult') },
    avalonActorScene('lady', '湖中仙女查验'),
    avalonActorScene('assassin', '刺客刺杀'),
    { id: 'ended', label: '结算', build: () => playAvalonTestGame(3) },
  ],
  ({ gameType, phase, roster }) => {
    const pending = Object.entries(roster).flatMap(([key, member]) => {
      if (!member || !('userId' in member)) return [];
      const seat = Number(key);
      if (phase.kind === 'vote' && phase.ballots[seat] === undefined) return [member.userId];
      if (
        phase.kind === 'quest' &&
        phase.teamSeats.includes(seat) &&
        phase.plays[seat] === undefined
      )
        return [member.userId];
      return [];
    });
    return { ...timedStage(gameType, phase), pending };
  },
);

const guess = () => submitDecryptoTestClues(buildDecryptoStateForPhase('playing'));
const decrypto = enginePreview(
  decryptoEngine,
  DECRYPTO_STATE_CODEC,
  [
    { id: 'lobby', label: '等待开局', build: () => buildDecryptoStateForPhase('lobby') },
    { id: 'teams', label: '分队', build: () => buildDecryptoStateForPhase('teams') },
    { id: 'preparing', label: '准备关键词', build: () => buildDecryptoStateForPhase('preparing') },
    { id: 'playing', label: '写线索', build: () => buildDecryptoStateForPhase('playing') },
    { id: 'guess', label: '解码', build: guess },
    { id: 'reveal', label: '逐项揭晓', build: () => submitDecryptoTestGuesses(guess()) },
    { id: 'ended', label: '结算', build: () => buildDecryptoStateForPhase('ended') },
  ],
  (state) => {
    if (state.phase.kind !== 'playing') return { stage: state.phase.kind };
    const game = state.phase.game;
    const stage = `${game.round}:${game.step}`;
    if (game.step !== 'reveal' || game.revealAt === null) return { stage };
    return { stage, timer: { at: game.revealAt, command: decryptoRevealCommand(state) } };
  },
);

const drawing = [{ guessers: [1], filesDrawing: false }];
const drawGuess = enginePreview(
  drawGuessEngine,
  DRAWGUESS_STATE_CODEC,
  [
    { id: 'lobby', label: '等待开局', build: () => buildDrawGuessTestState() },
    { id: 'wordSelect', label: '选词', build: playDrawGuessWordSelect },
    { id: 'drawing', label: '作画与猜词', build: () => playDrawGuessDrawing() },
    { id: 'roundEnd', label: '回合揭晓', build: () => playDrawGuessTestRoundEnd(drawing) },
    {
      id: 'ended',
      label: '结算',
      build: () =>
        playDrawGuessTestGame([
          { guessers: [1], filesDrawing: true, replay: replaySampleReference },
        ]),
    },
  ],
  (state) => timedStage(state.gameType, state.phase),
);
export const pictionary = enginePreview(
  pictionaryEngine,
  PICTIONARY_STATE_CODEC,
  [
    { id: 'lobby', label: '等待开局', build: () => buildPictionaryTestState() },
    {
      id: 'dealing',
      label: '分发题词',
      build: () =>
        playPictionaryTestRound({
          wordSource: 'normal',
          stopAt: { stepIndex: 0, phase: 'dealing' },
        }),
    },
    {
      id: 'opening',
      label: '出题',
      build: () => playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    },
    {
      id: 'transition',
      label: '传递题目',
      build: () => playPictionaryTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } }),
    },
    {
      id: 'draw',
      label: '作画',
      build: () => playPictionaryTestRound({ stopAt: { stepIndex: 1, phase: 'answering' } }),
    },
    {
      id: 'guess',
      label: '猜画',
      build: () => playPictionaryTestRound({ stopAt: { stepIndex: 2, phase: 'answering' } }),
    },
    {
      id: 'gallery',
      label: '回放',
      build: () =>
        playPictionaryTestRound({
          stopAt: {
            stepIndex: getPictionaryRelayStepCount(PICTIONARY_TEST_PLAYER_NAMES.length) - 1,
            phase: 'gallery',
          },
        }),
    },
    {
      id: 'ended',
      label: '结算',
      build: () => playPictionaryTestRound({ replay: replaySampleReference }),
    },
  ],
  (state) =>
    timedStage(state.gameType, {
      kind: `${state.phase}:${state.stepIndex}`,
      deadlineAt: state.deadlineAt,
    }),
);
const playing = () => startSpotmatchTestGame(buildSpotmatchTestLobby());
const spotmatch = enginePreview(
  spotmatchEngine,
  SPOTMATCH_STATE_CODEC,
  [
    { id: 'lobby', label: '等待开局', build: buildSpotmatchTestLobby },
    { id: 'playing', label: '找相同图案', build: playing },
    { id: 'ended', label: '结算', build: () => endSpotmatchTestGame(playing()) },
  ],
  (state) => ({ stage: state.phase.kind }),
);
export const moreScenarios = [avalon, decrypto, drawGuess, pictionary, spotmatch, ...wordGames];
