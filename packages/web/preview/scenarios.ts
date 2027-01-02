import {
  STORY_RELAY_STATE_CODEC,
  storyRelayEngine,
  type StoryRelayState,
} from '@game-judge/game-engine/games/storyrelay/public';
import {
  type GameState,
  GameStatus,
  getRoleDisplayName,
  getWerewolfViewModel,
  NIGHT_STEP_ORDER,
  type RoleId,
  WEREWOLF_STATE_CODEC,
  werewolfEngine,
} from '@game-judge/game-engine/games/werewolf/public';

import {
  createAssignedEngineGame,
  createEngineGame,
} from '@/games/werewolf/room/__tests__/harness/engineGame';
import {
  playBoardNight,
  playBoardNightGame,
} from '@/games/werewolf/room/__tests__/harness/engineNight';
import { nightScene } from '@/games/werewolf/room/__tests__/harness/nightScenes';
import { buildStoryRelayTestState, playStoryRelayTestRound } from '@/test-utils/storyrelayState';

import { enginePreview } from './enginePreview';

const roles: readonly RoleId[] = [
  'villager',
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
  'wolf',
  'seer',
  'witch',
  'hunter',
  'idiot',
];
const assignment = new Map(roles.map((role, seat) => [seat, role]));

function beforeNight(phase: 'seated' | 'ready') {
  const game = createAssignedEngineGame(roles, assignment);
  const { gameSequence } = game.getGameState();
  if (phase === 'seated') {
    game.dispatchAsHostOrThrow(
      { type: 'werewolf.game.restart', gameSequence, wasEnded: false },
      '返回满座房间',
    );
  } else {
    for (const seat of assignment.keys()) {
      game.dispatchAsSeatOrThrow(seat, { type: 'werewolf.role.viewed', gameSequence }, '查看身份');
    }
  }
  return game.getGameState();
}

function night(stop: 'wolf' | 'vote' | 'witch') {
  const game = createEngineGame(roles, assignment);
  game.assertStep('wolfKill');
  if (stop === 'wolf') return game.getGameState();
  const current = game.getGameState().nightState?.slice.current;
  if (!current) throw new Error('缺少狼刀步骤');
  for (const [seat, role] of assignment)
    if (role === 'wolf') {
      game.submitStepOrThrow(seat, { ...current, actionKey: 'wolfKill', seats: [0] }, '狼刀');
    }
  const vote = game.getGameState();
  if (stop === 'vote') return vote;
  const nowMs = vote.nightState?.slice.deadlineMs;
  if (nowMs == null) throw new Error('缺少狼刀截止时间');
  game.dispatchSystemOrThrow({ type: 'werewolf.phase.settleExpired' }, '狼刀结算', { nowMs });
  game.acknowledgePendingAudioOrThrow('女巫睁眼');
  game.assertStep('witchAction');
  return game.getGameState();
}

function wolfStatus(state: GameState) {
  const slice = state.nightState?.slice;
  const step = slice?.current;
  const pending = Object.entries(state.roster).flatMap(([key, member]) => {
    const seat = Number(key);
    if (!member || !('userId' in member)) return [];
    if (state.isAudioPlaying) return member.userId === state.hostUserId ? [member.userId] : [];
    if (state.status === GameStatus.Assigned)
      return state.roleViewedSeats.includes(seat) ? [] : [member.userId];
    if (!step) return [];
    const view = getWerewolfViewModel(state, { seat, isHost: member.userId === state.hostUserId });
    const voted = state.nightState?.facts.wolfVotes?.some((vote) => vote.actorSeat === seat);
    return view.step?.isActor && !(view.stepProgressKind === 'vote' && voted)
      ? [member.userId]
      : [];
  });
  return {
    stage: `${state.gameSequence}:${state.status}:${step?.serial}`,
    pending,
    timer:
      slice?.deadlineMs == null
        ? undefined
        : { at: slice.deadlineMs, command: { type: 'werewolf.phase.settleExpired' } },
  };
}
export const wolfPreview = enginePreview(
  werewolfEngine,
  WEREWOLF_STATE_CODEC,
  [
    { id: 'witch', label: '首夜 · 女巫救药与毒药', build: () => night('witch') },
    {
      id: 'unseated',
      label: '等待入座',
      build: () =>
        werewolfEngine.createInitialState(
          { templateRoles: roles, rules: { isSheriffElectionEnabled: false } },
          { roomCode: '1234', hostUserId: 'host', nowMs: 0, commandId: 'create' },
        ),
    },
    { id: 'seated', label: '全员入座 · 等待发牌', build: () => beforeNight('seated') },
    {
      id: 'assigned',
      label: '查看身份',
      build: () => createAssignedEngineGame(roles, assignment).getGameState(),
    },
    { id: 'ready', label: '全员已查看身份 · 等待入夜', build: () => beforeNight('ready') },
    { id: 'wolf', label: '狼人投票', build: () => night('wolf') },
    { id: 'vote', label: '狼刀投票 · 截止前', build: () => night('vote') },
    {
      id: 'hunter',
      label: '猎人确认',
      build: () => playBoardNight(roles, { stopAtStepId: 'hunterConfirm' }),
    },
    {
      id: 'seer',
      label: '预言家查验',
      build: () => playBoardNight(roles, { stopAtStepId: 'seerCheck' }),
    },
    {
      id: 'dawn',
      label: '天亮 · 首夜结算',
      build: () => {
        const game = playBoardNightGame(roles);
        game.acknowledgePendingAudioOrThrow('天亮播报');
        return game.getGameState();
      },
    },
    ...NIGHT_STEP_ORDER.map((stepId) => ({
      id: `night-${stepId}`,
      get label() {
        const { state, viewerSeat, action } = nightScene(stepId);
        const role = state.players[viewerSeat]?.role;
        if (!role) throw new Error(`Missing actor for ${stepId}`);
        return `首夜 · ${getRoleDisplayName(role)} · ${action.label}`;
      },
      actorSeat: () => nightScene(stepId).viewerSeat,
      build: () => nightScene(stepId).state,
    })),
    {
      id: 'sheriff',
      label: '天亮 · 警长竞选',
      build: () => playBoardNight(roles, { rules: { isSheriffElectionEnabled: true } }),
    },
  ],
  wolfStatus,
  (state, seat) => {
    const role = state.players[seat]?.role;
    return role ? getRoleDisplayName(role) : '';
  },
);

function dealingStory() {
  const { roster, config } = playStoryRelayTestRound({
    stopAt: { stepIndex: 0, phase: 'answering' },
  });
  const lobby = buildStoryRelayTestState({ roster, config: { ...config, wordSource: 'normal' } });
  const decision = storyRelayEngine.decide(
    lobby,
    { type: 'storyrelay.game.begin' },
    {
      actor: { kind: 'user', userId: lobby.hostUserId },
      controlledSeat: null,
      commandId: 'begin',
      nowMs: 1,
      randomSeed: 'preview',
    },
  );
  if (decision.kind === 'reject') throw new Error(`故事接龙分发题目失败：${decision.reason}`);
  return storyRelayEngine.normalize(decision.events.reduce(storyRelayEngine.evolve, lobby));
}

function relayStatus(state: StoryRelayState) {
  return {
    stage: `${state.roundId}:${state.stepIndex}:${state.phase}`,
    pending:
      state.phase === 'answering'
        ? state.participants.flatMap((p) =>
            p.userId && !state.readySeats.includes(p.seat) ? [p.userId] : [],
          )
        : [],
    timer:
      state.deadlineAt === null
        ? undefined
        : { at: state.deadlineAt, command: { type: 'storyrelay.phase.settleExpired' } },
  };
}
export const storyPreview = enginePreview(
  storyRelayEngine,
  STORY_RELAY_STATE_CODEC,
  [
    {
      id: 'writing',
      label: '故事接龙 · 长文续写',
      build: () =>
        playStoryRelayTestRound({
          passage: (_, seat) =>
            `第${seat + 1}封信写道：末班车开进了海底隧道，窗外的鲸鱼忽然停住，轻轻敲了三下玻璃。`,
          stopAt: { stepIndex: 1, phase: 'answering' },
        }),
    },
    { id: 'lobby', label: '等待开局', build: () => buildStoryRelayTestState() },
    { id: 'dealing', label: '分发题目', build: dealingStory },
    {
      id: 'opening',
      label: '写开头',
      build: () => playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'answering' } }),
    },
    {
      id: 'collecting',
      label: '故事收稿',
      build: () =>
        playStoryRelayTestRound({ receipts: 3, stopAt: { stepIndex: 0, phase: 'collecting' } }),
    },
    {
      id: 'transition',
      label: '换棒',
      build: () => playStoryRelayTestRound({ stopAt: { stepIndex: 0, phase: 'transition' } }),
    },
    {
      id: 'gallery',
      label: '故事揭晓',
      build: () => playStoryRelayTestRound({ stopAt: { stepIndex: 3, phase: 'gallery' } }),
    },
    { id: 'ended', label: '结算', build: () => playStoryRelayTestRound() },
  ],
  relayStatus,
);
