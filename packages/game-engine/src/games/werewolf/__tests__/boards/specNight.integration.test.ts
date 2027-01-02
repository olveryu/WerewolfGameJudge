import {
  describeWerewolfStepConfirmation,
  describeWerewolfViewConfirmation,
  type GameState,
  GameStatus,
  getRoleDisplayName,
  getWerewolfDaytimeAnnouncements,
  getWerewolfNightReview,
  getWerewolfViewModel,
  parseWerewolfState,
  projectWerewolfStateForUser,
  readWerewolfView,
  type RoleId,
  werewolfEngine,
} from '@game-judge/game-engine/games/werewolf/public';
import {
  STEP_RESULT_ACK_ACTION_KEY,
  STEP_SKIP_ACTION_KEY,
  type StepSubmission,
} from '@game-judge/game-engine/platform/steps';

import { createWerewolfGameEndedEffect } from '../../effects/gameEnded';
import { createGame } from './gameFactory';
import {
  currentStep,
  driveNight,
  executeStepsUntil,
  playScenarioNight,
  presentation,
  submit,
} from './nightDriver';
import { WILD_CHILD_CASES } from './nightScenarios';

describe('spec-driven night through production commands', () => {
  it.each(WILD_CHILD_CASES)(
    '$name: settles privately and survives recovery',
    ({ roles, choices, transformed }) => {
      const game = createGame([...roles], new Map(roles.map((role, seat) => [seat, role])));
      playScenarioNight(game, choices);
      const dawn = parseWerewolfState(JSON.parse(JSON.stringify(game.getGameState())));
      const role = transformed ? 'wolf' : 'wildChild';
      expect(dawn.nightState?.roles.identities[7]).toMatchObject({
        dealtRole: 'wildChild',
        currentRole: role,
      });
      const before = projectWerewolfStateForUser(dawn, 'player_7');
      expect(before.players[7]?.role).toBe('wildChild');
      expect(readWerewolfView(before, { seat: 7, isHost: false }).personalDaytimeViews).toEqual([]);
      game.dispatchAsSeatOrThrow(
        0,
        {
          type: 'werewolf.lastNightInfo.confirm',
          gameSequence: dawn.gameSequence,
        },
        'publish deaths',
      );
      const published = parseWerewolfState(JSON.parse(JSON.stringify(game.getGameState())));
      const child = projectWerewolfStateForUser(published, 'player_7');
      expect(child.players[7]?.role).toBe(role);
      expect(readWerewolfView(child, { seat: 7, isHost: false }).personalDaytimeViews).toEqual(
        transformed
          ? [expect.objectContaining({ key: 'wildChild', text: '你的榜样已出局，你已变为狼人' })]
          : [],
      );
      const other = projectWerewolfStateForUser(published, 'player_4');
      expect(other.players[7]?.role).toBeUndefined();
      expect(readWerewolfView(other, { seat: 4, isHost: false }).personalDaytimeViews).toEqual([]);
      const report = getWerewolfNightReview(published);
      expect(report.identities[7]?.roleId).toBe(role);
      expect(report.lines).toContainEqual(
        expect.objectContaining({ kind: 'action', roleId: 'wildChild', seat: 7 }),
      );
    },
  );

  it('derives each night perspective from one shared deal without displaying other roles', () => {
    const game = createGame('预女猎白');
    const wolf = game.findSeatByRole('wolf');
    const target = game.findSeatByRole('villager');
    const selection = { actionKey: 'wolfKill', seats: [target] };
    const active = game.getGameState();
    const projected = projectWerewolfStateForUser(
      active,
      wolf === 0 ? active.hostUserId : `player_${wolf}`,
    );
    const { step } = readWerewolfView(projected, { seat: wolf, isHost: wolf === 0 });
    expect(describeWerewolfViewConfirmation(step, selection)).toEqual(
      describeWerewolfStepConfirmation(active, wolf, selection),
    );
    submit(game, wolf, selection);
    const state = parseWerewolfState(JSON.parse(JSON.stringify(game.getGameState())));
    for (const seat of [wolf, target, 0, null]) {
      const userId = seat === null ? 'observer' : seat === 0 ? state.hostUserId : `player_${seat}`;
      const viewer = { seat, isHost: userId === state.hostUserId };
      const view = projectWerewolfStateForUser(state, userId);
      expect(readWerewolfView(view, viewer)).toEqual(getWerewolfViewModel(state, viewer));
      expect(
        Object.values(view.players)
          .filter((player) => player?.role)
          .map((player) => player?.seat),
      ).toEqual(seat === null ? [] : [seat]);
      expect(view.display.report).toBeNull();
      expect(view).not.toHaveProperty('nightState');
    }
  });

  it('only releases an authorized report, and never leaks registration or open ballots', () => {
    const game = createGame('预女猎白');
    driveNight(game, {});
    const { gameSequence } = game.getGameState();
    expect(
      game.dispatch({
        type: 'werewolf.review.share',
        gameSequence: gameSequence + 1,
        allowedSeats: [1],
      }),
    ).toMatchObject({
      kind: 'rejected',
      reason: 'invalid_status',
    });
    expect(projectWerewolfStateForUser(game.getGameState(), 'player_1').display.report).toBeNull();
    const state = {
      ...game.getGameState(),
      status: GameStatus.Day,
      lastNightInfoConfirmed: true,
      nightReviewAllowedSeats: [1],
    };
    const registration = {
      phase: 'registration',
      decisionSerial: 1,
      registeredSeats: [1, 2],
      withdrawnSeats: [],
      completedRounds: [],
    } as const;
    const registered = { ...state, sheriffElection: registration };
    const project = (userId: string) => projectWerewolfStateForUser(registered, userId);
    expect(project(state.hostUserId).sheriffElection?.registeredSeats).toEqual([]);
    expect(project('player_1').sheriffElection?.registeredSeats).toEqual([1]);
    expect(project('player_1').display.report?.identities).toHaveLength(12);
    expect(project('player_2').display.report).toBeNull();
    expect(registered.sheriffElection.registeredSeats).toEqual([1, 2]);
    expect(
      projectWerewolfStateForUser({ ...registered, nightReviewAllowedSeats: [] }, 'player_1')
        .display.report,
    ).toBeNull();
    expect(project('observer').display.report?.identities).toHaveLength(12);
    const voting = {
      ...state,
      sheriffElection: {
        ...registration,
        phase: 'firstVote',
        candidateSeats: [1, 2],
        eligibleVoterSeats: [0, 3, 4],
        ballots: { 0: 2, 3: null },
      },
    } as const;
    const host = projectWerewolfStateForUser(voting, state.hostUserId);
    expect(voting.sheriffElection.ballots).toEqual({ 0: 2, 3: null });
    expect(host.sheriffElection?.phase === 'firstVote' && host.sheriffElection.ballots).toEqual({
      0: 2,
    });
    expect(host.display.voteProgress).toEqual({
      submittedCount: 2,
      eligibleCount: 3,
      pendingSeats: [4],
    });
  });
  it.each([
    { humans: 5, bots: 0, practice: true },
    { humans: 6, bots: 0, practice: false },
    { humans: 6, bots: 1, practice: false },
  ])(
    'freezes settlement and MVP eligibility with $humans humans and $bots bots',
    ({ humans, bots, practice }) => {
      const context = createGame(Array<RoleId>(humans + bots).fill('villager'), undefined, {
        botSeats: bots ? [humans] : [],
      });
      const state = context.getGameState();
      expect(state.status).toBe(GameStatus.Ended);
      const effect = createWerewolfGameEndedEffect(state, 1000);
      if (bots) expect(effect).toBeNull();
      else
        expect(effect?.payload.history).toEqual({
          practice,
          players: Array.from({ length: humans }, (_, seat) => ({
            seat,
            userId: seat === 0 ? state.hostUserId : `player_${seat}`,
            role: 'villager',
            team: 'villager',
            outcome: null,
            score: null,
            details: null,
          })),
        });
      const decision = werewolfEngine.decide(
        state,
        {
          type: 'werewolf.mvp.select',
          selection: {
            roleRevealRandomNonce: state.roleRevealRandomNonce ?? null,
            mvpUserId: 'player_1',
          },
        },
        {
          actor: { kind: 'user', userId: state.hostUserId },
          controlledSeat: null,
          commandId: 'mvp',
          randomSeed: 'mvp',
          nowMs: 1234567,
        },
      );
      if (decision.kind === 'reject') throw new Error(decision.reason);
      expect(decision.effects.map(({ type }) => type)).toEqual(
        bots || practice ? [] : ['werewolf.mvp.awarded'],
      );
    },
  );

  it('projects declared daytime information from settled actions, including skipped skills', () => {
    const context = createGame(['wolf', 'villager', 'silenceElder', 'votebanElder', 'crow']);
    const target = context.findSeatByRole('villager');
    expect(target).toBeGreaterThanOrEqual(0);
    driveNight(context, {
      silenceElderSilence: { actionKey: 'silenceElderSilence', seats: [target] },
      crowCurse: { actionKey: 'crowCurse', seats: [target] },
    });

    expect(getWerewolfDaytimeAnnouncements(context.getGameState())).toEqual([
      expect.objectContaining({
        key: 'silenceElder',
        timing: 'daySpeech',
        message: `${target + 1}号被禁言`,
      }),
      expect.objectContaining({
        key: 'votebanElder',
        timing: 'daySpeech',
        message: '昨夜没有禁票',
      }),
      expect.objectContaining({
        key: 'crow',
        timing: 'exileVote',
        message: `${target + 1}号被诅咒（放逐+1票）`,
      }),
    ]);
  });

  it('announces the actual landing seat after a magician swap', () => {
    const context = createGame(['magician', 'crow', 'wolf', 'villager', 'villager']);
    driveNight(context, {
      magicianSwap: { actionKey: 'magicianSwap', seats: [3, 4] },
      crowCurse: { actionKey: 'crowCurse', seats: [3] },
    });
    expect(getWerewolfDaytimeAnnouncements(context.getGameState())).toEqual([
      expect.objectContaining({ key: 'crow', message: '5号被诅咒（放逐+1票）' }),
    ]);
  });

  it('finishes an empty night plan with a valid persisted state', () => {
    const context = createGame(['villager', 'villager', 'villager']);
    const state = context.getGameState();

    expect(state.status).toBe(GameStatus.Ended);
    expect(state.nightState?.slice.order).toEqual([]);
    expect(state.lastNightDeaths).toEqual([]);
    expect(getWerewolfDaytimeAnnouncements(state)).toEqual([]);
    expect(parseWerewolfState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('keeps wolf votes revisable without reopening the countdown and rejects stale submissions', () => {
    const context = createGame('预女猎白');
    const state = context.getGameState();
    const wolves = Object.values(state.players).flatMap((player) =>
      player?.role === 'wolf' ? [player.seat] : [],
    );
    const [first, ...others] = wolves;
    const target = context.findSeatByRole('villager');
    if (first === undefined || others.length === 0 || target < 0) {
      throw new Error('[FAIL-FAST] Wolf-vote fixture is incomplete');
    }
    const step = currentStep(state);
    expect(step.stepId).toBe('wolfKill');
    submit(context, first, { actionKey: 'wolfKill', seats: [target] });
    submit(context, first, { actionKey: 'wolfKillWithdraw' });
    expect(context.getGameState().nightState?.slice.deadlineMs).toBeNull();
    for (const seat of others) submit(context, seat, { actionKey: 'wolfKill', seats: [target] });
    expect(presentation(context.getGameState(), first)?.progress).toEqual({
      done: wolves.length - 1,
      total: wolves.length,
    });
    const stale: StepSubmission = {
      ...step,
      serial: step.serial + 1,
      actionKey: 'wolfKillAbstain',
    };
    expect(
      context.dispatchAsSeat(first, {
        type: 'werewolf.step.submit',
        gameSequence: state.gameSequence,
        submission: stale,
      }),
    ).toMatchObject({ kind: 'rejected', reason: 'REASON_STEP_STALE' });
    submit(context, first, { actionKey: 'wolfKill', seats: [target] });
    const deadline = context.getGameState().nightState?.slice.deadlineMs;
    if (deadline == null) throw new Error('[FAIL-FAST] Wolf countdown was not armed');
    expect(
      context.dispatchAsSeat(first, {
        type: 'werewolf.step.submit',
        gameSequence: state.gameSequence,
        submission: { ...step, actionKey: 'wolfKillWithdraw' },
      }),
    ).toMatchObject({ kind: 'rejected' });
    context.dispatchSystemOrThrow({ type: 'werewolf.phase.settleExpired' }, 'settle wolf vote', {
      nowMs: deadline,
    });
    expect(context.getGameState().nightState?.wolfKill?.target).toBe(target);
  });

  it('settles disagreeing cupid-board votes as no attack after the countdown', () => {
    const roles: RoleId[] = [
      'cupid',
      'wolf',
      'wolf',
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles);
    expect(
      executeStepsUntil(context, 'wolfKill', {
        cupidChooseLovers: { actionKey: 'cupidChooseLovers', seats: [6, 7] },
      }),
    ).toBe(true);
    submit(context, 1, { actionKey: 'wolfKill', seats: [6] });
    submit(context, 2, { actionKey: 'wolfKill', seats: [7] });
    const deadline = context.getGameState().nightState?.slice.deadlineMs;
    if (deadline == null) throw new Error('[FAIL-FAST] Disagreeing votes did not arm a countdown');
    context.dispatchSystemOrThrow(
      { type: 'werewolf.phase.settleExpired' },
      'settle disagreeing wolf votes',
      { nowMs: deadline },
    );
    expect(context.getGameState().nightState?.wolfKill).toMatchObject({
      target: null,
      verdict: { type: 'splitTied' },
    });
  });

  it('honours the last attack or abstention before cutoff even when the alarm is delayed', () => {
    const context = createGame(['wolf', 'villager', 'villager']);
    const state = context.getGameState();
    const step = currentStep(state);
    const vote = (seat: number | null, nowMs: number) =>
      context.dispatchAsSeat(
        0,
        {
          type: 'werewolf.step.submit',
          gameSequence: state.gameSequence,
          submission:
            seat === null
              ? { ...step, actionKey: 'wolfKillAbstain' }
              : { ...step, actionKey: 'wolfKill', seats: [seat] },
        },
        { nowMs },
      );
    expect(vote(1, 1000).kind).toBe('committed');
    expect(vote(2, 4000).kind).toBe('committed');
    expect(context.getGameState().nightState?.facts.wolfVotes).toMatchObject([{ chosenSeat: 2 }]);
    expect(vote(null, 5999).kind).toBe('committed');
    expect(context.getGameState().nightState?.slice.deadlineMs).toBe(6000);
    expect(vote(1, 6000).kind).toBe('rejected');
    expect(vote(2, 6500).kind).toBe('rejected');
    context.dispatchSystemOrThrow({ type: 'werewolf.phase.settleExpired' }, 'late alarm', {
      nowMs: 7000,
    });
    expect(context.getGameState().nightState?.wolfKill?.target).toBeNull();
  });

  it('keeps a fixed countdown when the pack cannot attack', () => {
    const roles: RoleId[] = [
      'wolf',
      'wolf',
      'poisoner',
      'seer',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles);
    submit(context, 0, { actionKey: 'wolfKillAbstain' });
    submit(context, 1, { actionKey: 'wolfKillAbstain' });
    expect(context.getGameState().nightState?.slice.deadlineMs).not.toBeNull();

    const deadline = context.getGameState().nightState?.slice.deadlineMs;
    submit(context, 0, { actionKey: 'wolfKillAbstain' });
    expect(context.getGameState().nightState?.slice.deadlineMs).toBe(deadline);
  });

  it('reports only wolves who actually attacked the shared target, in seat order', () => {
    const game = createGame([
      'wolf',
      'wolf',
      'wolf',
      'villager',
      'villager',
      'villager',
      'villager',
    ]);
    submit(game, 2, { actionKey: 'wolfKill', seats: [4] });
    submit(game, 1, { actionKey: 'wolfKillAbstain' });
    submit(game, 0, { actionKey: 'wolfKill', seats: [4] });
    driveNight(game, {});
    const line = getWerewolfNightReview(game.getGameState()).lines.find(
      (entry) => entry.stepId === 'wolfKill',
    );
    expect(line).toMatchObject({
      kind: 'explanation',
      text: '狼队（1、3号）袭击5号',
      attack: { voters: [0, 2], target: 4 },
    });
  });

  it('retains the chosen seat during play and reports the landing after a swap', () => {
    const roles: RoleId[] = [
      'magician',
      'wolf',
      'wolf',
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles);
    driveNight(context, {
      magicianSwap: { actionKey: 'magicianSwap', seats: [6, 7] },
      wolfKill: { actionKey: 'wolfKill', seats: [6] },
      witchAction: { actionKey: 'antidote' },
      seerCheck: { actionKey: 'seerCheck', seats: [6] },
    });
    const state = context.getGameState();
    expect(state.lastNightDeaths).toEqual([]);
    expect(state.nightState?.slice.records.seerCheck?.bySeat[3]?.result).toMatchObject({
      chosenSeat: 6,
      landingSeat: 7,
    });
    const review = getWerewolfNightReview(state);
    expect(review.lines.find((line) => line.stepId === 'wolfKill')).not.toHaveProperty('attack');
    expect(review.lines).toEqual(
      expect.arrayContaining([
        {
          kind: 'explanation',
          stepId: 'wolfKill',
          text: '狼队（2、3号）袭击7号（实际为8号）',
          summary: { subject: '狼队', phrase: '（2、3号）袭击7号（实际为8号）' },
        },
        expect.objectContaining({
          kind: 'action',
          roleId: 'witch',
          phrase: '对7号用解药（实际为8号）',
        }),
        expect.objectContaining({ kind: 'action', roleId: 'witch', phrase: '未毒杀' }),
      ]),
    );
    expect(
      review.lines?.filter((line) => line.kind === 'action' && line.roleId === 'wolf'),
    ).toEqual([]);
    expect(parseWerewolfState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('reports both unused witch potions separately', () => {
    const context = createGame('预女猎白');
    driveNight(context, {});
    expect(getWerewolfNightReview(context.getGameState()).lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'action',
          roleId: 'witch',
          actionKey: 'antidote',
          phrase: '未用解药',
        }),
        expect.objectContaining({
          kind: 'action',
          roleId: 'witch',
          actionKey: 'poison',
          phrase: '未毒杀',
        }),
      ]),
    );
  });

  it('keeps a solo hunter view personal and includes its status in the review', () => {
    const context = createGame(['hunter']);
    const state = context.getGameState();
    const botState: GameState = { ...state, roster: { 0: { seat: 0, kind: 'bot' } } };
    expect(
      getWerewolfViewModel(botState, { seat: null, isHost: true }).canAcknowledgeStepBots,
    ).toBe(false);

    driveNight(context, {});
    expect(getWerewolfNightReview(context.getGameState()).lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'action', roleId: 'hunter', phrase: '可以发动' }),
      ]),
    );
  });

  it('offers bot acknowledgement and seat progress for a declared all-player view', () => {
    const context = createGame(['cupid', 'villager']);
    submit(context, 0, { actionKey: 'cupidChooseLovers', seats: [0, 1] });
    context.acknowledgePendingAudioOrThrow('begin lovers reveal');
    submit(context, 0, { actionKey: 'cupidLoversReveal' });
    const state = context.getGameState();
    const botState: GameState = {
      ...state,
      roster: { ...state.roster, 1: { seat: 1, kind: 'bot' } },
    };
    const view = getWerewolfViewModel(botState, { seat: 0, isHost: true });
    expect(view.canAcknowledgeStepBots).toBe(true);
    expect(view.stepSeatStatuses[0]).toEqual({ kind: 'ready' });

    const current = currentStep(botState);
    const command = {
      type: 'werewolf.step.ackBots',
      gameSequence: botState.gameSequence,
      ...current,
    } as const;
    const host = {
      actor: { kind: 'user', userId: botState.hostUserId },
      controlledSeat: null,
      nowMs: 1_000_100,
      commandId: 'acknowledge-bots',
      randomSeed: 'bot-acknowledgement',
    } as const;
    expect(
      werewolfEngine.decide(botState, { ...command, serial: current.serial + 1 }, host),
    ).toMatchObject({ kind: 'reject', reason: 'REASON_STEP_STALE' });
    const decision = werewolfEngine.decide(botState, command, host);
    if (decision.kind === 'reject')
      throw new Error(`[TEST] bot acknowledgement: ${decision.reason}`);
    const acknowledged = decision.events.reduce(werewolfEngine.evolve, botState);
    expect(
      acknowledged.nightState?.slice.records.cupidLoversReveal?.bySeat[1]?.submissions,
    ).toEqual([expect.objectContaining({ actionKey: 'cupidLoversReveal' })]);
  });

  it('holds bot acknowledgement while the all-player view narration plays', () => {
    const context = createGame(['cupid', 'villager']);
    submit(context, 0, { actionKey: 'cupidChooseLovers', seats: [0, 1] });
    const state = context.getGameState();
    expect(state.isAudioPlaying).toBe(true);
    const botState: GameState = {
      ...state,
      roster: { ...state.roster, 1: { seat: 1, kind: 'bot' } },
    };
    expect(getWerewolfViewModel(botState, { seat: 0, isHost: true }).canAcknowledgeStepBots).toBe(
      false,
    );
    const host = {
      actor: { kind: 'user', userId: botState.hostUserId },
      controlledSeat: null,
      nowMs: 1_000_100,
      commandId: 'acknowledge-bots-during-narration',
      randomSeed: 'bot-acknowledgement',
    } as const;
    expect(
      werewolfEngine.decide(
        botState,
        {
          type: 'werewolf.step.ackBots',
          gameSequence: botState.gameSequence,
          ...currentStep(botState),
        },
        host,
      ),
    ).toEqual({ kind: 'reject', reason: 'forbidden_while_audio_playing' });
  });

  it('answers bot acknowledgement on a personal step with the narration reason first', () => {
    const context = createGame(['cupid', 'villager']);
    const state = context.getGameState();
    const botState: GameState = {
      ...state,
      roster: { ...state.roster, 1: { seat: 1, kind: 'bot' } },
    };
    expect(currentStep(botState).stepId).toBe('cupidChooseLovers');
    const command = {
      type: 'werewolf.step.ackBots',
      gameSequence: botState.gameSequence,
      ...currentStep(botState),
    } as const;
    const host = {
      actor: { kind: 'user', userId: botState.hostUserId },
      controlledSeat: null,
      nowMs: 1_000_100,
      commandId: 'acknowledge-bots-on-personal-step',
      randomSeed: 'bot-acknowledgement',
    } as const;
    expect(werewolfEngine.decide({ ...botState, isAudioPlaying: true }, command, host)).toEqual({
      kind: 'reject',
      reason: 'forbidden_while_audio_playing',
    });
    expect(werewolfEngine.decide({ ...botState, isAudioPlaying: false }, command, host)).toEqual({
      kind: 'reject',
      reason: 'REASON_STEP_STALE',
    });
  });

  it('reports the swapped landing together with nightmare and shadow details', () => {
    const roles: RoleId[] = [
      'magician',
      'shadow',
      'avenger',
      'nightmare',
      'wolf',
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles);
    driveNight(context, {
      magicianSwap: { actionKey: 'magicianSwap', seats: [2, 8] },
      shadowChooseMimic: { actionKey: 'shadowChooseMimic', seats: [8] },
      nightmareBlock: { actionKey: 'nightmareBlock', seats: [8] },
    });
    expect(getWerewolfNightReview(context.getGameState()).lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'action',
          roleId: 'shadow',
          phrase: '模仿9号（实际为3号）（绑定）',
        }),
        expect.objectContaining({
          kind: 'action',
          roleId: 'nightmare',
          phrase: '恐惧9号（实际为3号）（复仇者，技能无效）',
        }),
      ]),
    );
  });

  it('attributes each poison death and reports the poisoned hunter status', () => {
    const roles: RoleId[] = [
      'wolf',
      'poisoner',
      'witch',
      'seer',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles);
    driveNight(context, {
      poisonerPoison: { actionKey: 'poisonerPoison', seats: [4] },
      witchAction: { actionKey: 'poison', seats: [6] },
    });
    const restored = parseWerewolfState(JSON.parse(JSON.stringify(context.getGameState())));
    const review = getWerewolfNightReview(restored);
    expect(restored.nightState?.resolution?.causes).toMatchObject({ 4: ['poison'], 6: ['poison'] });
    expect(review.deaths).toEqual(
      expect.arrayContaining([
        { seat: 4, reason: 'poison', note: { kind: 'poisonedBy', actorRoleId: 'poisoner' } },
        { seat: 6, reason: 'poison', note: { kind: 'poisonedBy', actorRoleId: 'witch' } },
      ]),
    );
    expect(review.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'action', roleId: 'hunter', phrase: '不能发动' }),
      ]),
    );
  });

  it('reports bottom cards and the card selected through the real night', () => {
    const roles: RoleId[] = [
      'seedWolf',
      'wolf',
      'treasureMaster',
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles, undefined, { randomSeed: 'bottom-fixture-1' });
    const actorSeat = context.findSeatByRole('treasureMaster');
    if (actorSeat < 0) throw new Error('[FAIL-FAST] Treasure master was dealt to the bottom');
    driveNight(context, {});
    const state = context.getGameState();
    const record = state.nightState?.slice.records.treasureMasterChoose?.bySeat[actorSeat];
    const cardIndex = record?.submissions.find(
      (submission) => submission.actionKey === 'treasureMasterChoose',
    )?.cardIndex;
    const chosenRole = cardIndex == null ? undefined : state.bottomCards?.[cardIndex];
    if (chosenRole === undefined) throw new Error('[FAIL-FAST] Missing selected bottom card');
    const review = getWerewolfNightReview(state);
    expect(review.bottomCards).toEqual(state.bottomCards);
    expect(review.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'action',
          seat: actorSeat,
          roleId: 'treasureMaster',
          phrase: '选择底牌',
          result: `（获得的技能：${getRoleDisplayName(chosenRole)}）`,
        }),
      ]),
    );
  });

  it('round-trips an infected treasure master without losing the dealt-card identity', () => {
    const roles: RoleId[] = [
      'seedWolf',
      'wolf',
      'treasureMaster',
      'seer',
      'witch',
      'hunter',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
      'villager',
    ];
    const context = createGame(roles, undefined, { randomSeed: 'bottom-fixture-1' });
    const target = context.findSeatByRole('treasureMaster');
    expect(target).toBeGreaterThanOrEqual(0);
    driveNight(context, {
      wolfKill: { actionKey: 'wolfKill', seats: [target] },
      seedWolfInfect: { actionKey: 'seedWolfInfect' },
    });
    const state = context.getGameState();
    expect(state.nightState?.roles.identities[target]).toMatchObject({
      dealtRole: 'treasureMaster',
      currentRole: 'wolf',
    });
    expect(parseWerewolfState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('shows the wound status only to the masked man, and only after the deaths are published', () => {
    const roles: RoleId[] = [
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
      'maskedMan',
      'guard',
    ];
    const context = createGame(roles, new Map(roles.map((roleId, seat) => [seat, roleId])));
    driveNight(context, { wolfKill: { actionKey: 'wolfKill', seats: [10] } });
    const viewsOf = (seat: number) =>
      getWerewolfViewModel(context.getGameState(), { seat, isHost: seat === 0 })
        .personalDaytimeViews;

    expect(context.getGameState().lastNightDeaths).toEqual([]);
    expect(viewsOf(10)).toEqual([]);

    context.dispatchAsSeatOrThrow(
      0,
      { type: 'werewolf.lastNightInfo.confirm', gameSequence: context.getGameState().gameSequence },
      'publish the night deaths',
    );

    expect(viewsOf(10)).toEqual([
      {
        key: 'maskedMan',
        label: '查看负伤状态',
        prompt: '请在自己发言结束后再查看',
        title: '负伤状态',
        text: '你已负伤，请宣布出局',
      },
    ]);
    expect(viewsOf(9)).toEqual([]);
    expect(viewsOf(0)).toEqual([]);
  });

  it('gives an unharmed masked man the same card with a different answer', () => {
    const roles: RoleId[] = [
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
      'maskedMan',
      'guard',
    ];
    const context = createGame(roles, new Map(roles.map((roleId, seat) => [seat, roleId])));
    driveNight(context, { wolfKill: { actionKey: 'wolfKill', seats: [0] } });
    context.dispatchAsSeatOrThrow(
      0,
      { type: 'werewolf.lastNightInfo.confirm', gameSequence: context.getGameState().gameSequence },
      'publish the night deaths',
    );

    expect(
      getWerewolfViewModel(context.getGameState(), { seat: 10, isHost: false })
        .personalDaytimeViews,
    ).toMatchObject([{ label: '查看负伤状态', text: '你没有负伤' }]);
  });

  it('offers no skip once the wolf robot has learned, while the hunter status is still unread', () => {
    const roles: RoleId[] = [
      'villager',
      'villager',
      'villager',
      'hunter',
      'wolf',
      'wolf',
      'wolf',
      'wolfRobot',
      'seer',
      'witch',
      'guard',
      'psychic',
    ];
    const context = createGame(roles, new Map(roles.map((roleId, seat) => [seat, roleId])));
    expect(
      executeStepsUntil(context, 'wolfRobotLearn', {
        wolfKill: { actionKey: 'wolfKill', seats: [0] },
      }),
    ).toBe(true);
    submit(context, 7, { actionKey: 'wolfRobotLearn', seats: [3] });
    submit(context, 7, { actionKey: STEP_RESULT_ACK_ACTION_KEY });

    const state = context.getGameState();
    expect(
      presentation(state, 7)
        ?.actions.filter((action) => action.availability.kind === 'available')
        .map((action) => action.key),
    ).toEqual(['wolfRobotHunterStatus']);
    expect(
      context.dispatchAsSeat(7, {
        type: 'werewolf.step.submit',
        gameSequence: state.gameSequence,
        submission: { ...currentStep(state), actionKey: STEP_SKIP_ACTION_KEY },
      }).kind,
    ).toBe('rejected');
  });
});
