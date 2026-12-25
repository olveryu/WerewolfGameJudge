/** Pure Werewolf host-management projection. It does not execute or authorize game commands. */

import {
  GameStatus,
  type WerewolfDaytimeAnnouncement,
} from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import sheriffBadge from '@/assets/journal/sheriff.svg';
import sunset from '@/assets/journal/sunset.webp';
import { applyAudioPlaybackLock } from '@/features/room/model/audioPlaybackLock';
import {
  buildAssignRolesAction,
  buildClearSeatsAction,
  buildCommandHostAction,
  buildEnabledHostAction,
  buildFillBotsAction,
  buildHostPressAction,
  buildMarkBotsViewedAction,
  buildMusicSettingsAction,
  buildResetToLobbyAction,
  buildRoomConfigAction,
  buildStartGameAction,
  createViewingBeginGate,
  HOST_ACTION_KEYS,
  hostActionTask,
  hostMessageTask,
  hostMovesTask,
  type RoomHostActionDescriptor,
  type RoomHostPress,
  seatShortageReason,
  viewedProgressReason,
} from '@/features/room/model/hostManagementActions';
import {
  type RoomActionConfirmation,
  type RoomHostAction,
  viewConfirmation,
} from '@/features/room/model/RoomAction';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import type {
  RoomHostManagementModel,
  RoomHostTask,
} from '@/features/room/model/RoomHostManagement';
import { buildRoundRecordHostAction } from '@/features/room/model/roundRecordAction';
import {
  PANEL_FLOW_ACTION_KEYS,
  type PanelFlowProgress,
  resolvePanelFlowCurrentStep,
} from '@/games/werewolf/room/day/panelFlow';
import {
  sheriffActionKey,
  type SheriffElectionPanelModel,
} from '@/games/werewolf/room/day/useSheriffElection';
import { TESTIDS } from '@/testids';

import { WEREWOLF_ACTION_KEYS } from './werewolfActionKeys';

/**
 * What each seat views before night: the begin gate's reason, the plague task card and the
 * host wait line (werewolfGuideMessage) all name it.
 */
export const WEREWOLF_VIEWED_NOUN = '角色';

/** The host flow controls the panel can trigger; each opens its confirm dialog. */
export type WerewolfHostControlAction = 'prepareToFlip' | 'startGame' | 'restart';

/**
 * Until last night's info is confirmed, its view keys submit the confirmation: `ask` shows the
 * info and its 知道了 runs `submit` under the `actionKey` the key hands it, so the key is busy only
 * while the confirmation runs, not while the info is read.
 */
export interface LastNightConfirmation {
  readonly ask: (run: () => void) => void;
  readonly submit: (actionKey: string) => Promise<unknown>;
}

interface WerewolfHostManagementInput {
  readonly roomStatus: GameStatus;
  /** Client-local Day/Ended flow progress (panelFlow.ts). */
  readonly panelFlow: PanelFlowProgress;
  /** The host has granted the review to at least one seat. */
  readonly isReviewShared: boolean;
  readonly isPlagueMode: boolean;
  readonly hasUnviewedOwnRole: boolean;
  readonly seatedCount: number;
  readonly viewedCount: number;
  readonly totalSeats: number;
  readonly isAudioPlaying: boolean;
  readonly mvpSeat: number | null;
  readonly onSelectMvp: () => void;
  readonly canMarkAllBotsViewed: boolean;
  readonly canMarkAllBotsGroupConfirmed: boolean;
  readonly capabilities: Pick<
    RoomCapabilities,
    'canConfigureGame' | 'canClearSeats' | 'canFillBots'
  >;
  readonly sheriffElection: SheriffElectionPanelModel | null;
  /** Submits `action` under the host key's `actionKey` (the builder hands it over). */
  readonly onHostControl: (
    action: WerewolfHostControlAction,
    actionKey: string,
  ) => Promise<unknown>;
  readonly hostControlConfirmations: Readonly<
    Record<WerewolfHostControlAction, RoomActionConfirmation>
  >;
  readonly onMarkAllBotsViewed: (actionKey: string) => Promise<unknown>;
  /** Submits under the `actionKey` the host key hands it. */
  readonly onMarkAllBotsGroupConfirmed: (actionKey: string) => Promise<unknown>;
  readonly onMusicSettings: () => void;
  /** Opens the seat picker that grants seats access to the review. */
  readonly onGrantReviewAccess: () => void;
  /** Shows last night's info once it is confirmed (an open key). */
  readonly onLastNightInfo: () => void;
  readonly onLastNightDeaths: () => void;
  readonly lastNightConfirmation: LastNightConfirmation;
  readonly announcements: readonly WerewolfDaytimeAnnouncement[];
  readonly onAnnouncement: (announcement: WerewolfDaytimeAnnouncement) => void;
}

/** The host's key that closes the election's current phase; null while it cannot be advanced. */
export function createSheriffAdvanceAction(
  election: SheriffElectionPanelModel,
): RoomHostAction | null {
  if (!election.view.canAdvance || election.view.advanceLabel === null) return null;
  const descriptor: RoomHostActionDescriptor = {
    key: sheriffActionKey({ kind: 'advance' }),
    label: election.view.advanceLabel,
    icon: 'arrow-forward-outline',
    category: 'host',
    testID: TESTIDS.sheriffAdvanceButton,
    confirmation:
      election.view.phase === 'registration'
        ? { title: '结束报名？', body: '结束后，未报名的玩家不能再参选。' }
        : { title: '结束发言？', body: '确认后将推进警长竞选。' },
  };
  return buildCommandHostAction(descriptor, election.advance);
}

/** The host's key that ends the election by self-destruct, offered while candidates speak or vote. */
export function createSheriffSelfDestructAction(
  election: SheriffElectionPanelModel,
): RoomHostAction | null {
  const canEndBySelfDestruct =
    election.view.phase === 'candidateSpeech' ||
    election.view.phase === 'runoffSpeech' ||
    election.view.phase === 'firstVote' ||
    election.view.phase === 'runoffVote';
  if (!canEndBySelfDestruct) return null;
  const consequence = {
    lead: '确认后，本次警长竞选将直接结束且',
    emphasis: '不产生警长。',
  };
  const descriptor: RoomHostActionDescriptor = {
    key: sheriffActionKey({ kind: 'endBySelfDestruct' }),
    label: '自爆结束竞选',
    icon: 'warning-outline',
    category: 'danger',
    testID: TESTIDS.sheriffSelfDestructButton,
    confirmation: {
      title: '自爆结束竞选？',
      scene: {
        drawing: 'claw',
        context: '警长竞选 · 狼人自爆',
        landscape: sunset,
        emblem: sheriffBadge,
        consequence,
      },
      body: consequence.lead + consequence.emphasis,
      facts: [
        ['线下决定', '单爆、双爆，以及单爆后是否在下一天退水并直接投票，请按本局规则线下决定。'],
        ['应用范围', '应用不判断或记录自爆次数。'],
      ],
      tone: 'danger',
      confirmLabel: '结束竞选',
    },
  };
  return buildCommandHostAction(descriptor, election.endBySelfDestruct);
}

/**
 * 评选 MVP: an open key for the picker, whose confirm key submits under
 * WEREWOLF_ACTION_KEYS.selectMvp. Once an MVP is chosen it is a record.
 */
function createSelectMvpAction(input: WerewolfHostManagementInput): RoomHostAction {
  const descriptor: RoomHostActionDescriptor = {
    key: WEREWOLF_ACTION_KEYS.selectMvp,
    label: input.mvpSeat === null ? '评选 MVP' : `本局 MVP：${formatSeat(input.mvpSeat)}`,
    icon: 'trophy-outline',
    category: 'host',
  };
  return input.mvpSeat === null
    ? buildEnabledHostAction(descriptor, input.onSelectMvp)
    : { ...descriptor, press: { kind: 'blocked', reason: null } };
}

function createCurrentFlowActions(input: WerewolfHostManagementInput): RoomHostAction[] {
  switch (input.roomStatus) {
    case GameStatus.Unseated:
    case GameStatus.Seated: {
      // Availability lives on the action: while seats are open the
      // action itself renders disabled with the seat-count reason, and
      // the console derives its blocked state from the disabled
      // primary action — the same shape as the start-game action once
      // roles are assigned. A server-side rejection surfaces via the
      // failure alert.
      const seatsOpen = input.seatedCount < input.totalSeats;
      return [
        buildAssignRolesAction({
          confirmation: input.hostControlConfirmations.prepareToFlip,
          submit: (actionKey) => input.onHostControl('prepareToFlip', actionKey),
          isEnabled: !seatsOpen,
          disabledReason: seatsOpen
            ? seatShortageReason(input.totalSeats, input.seatedCount)
            : null,
        }),
      ];
    }
    case GameStatus.Ready:
      return input.isPlagueMode
        ? []
        : [
            buildStartGameAction({
              confirmation: input.hostControlConfirmations.startGame,
              submit: (actionKey) => input.onHostControl('startGame', actionKey),
            }),
          ];
    case GameStatus.Day: {
      if (input.sheriffElection === null) return [];
      const actions: RoomHostAction[] = [];
      const advanceAction = createSheriffAdvanceAction(input.sheriffElection);
      const selfDestructAction = createSheriffSelfDestructAction(input.sheriffElection);
      if (advanceAction !== null) actions.push(advanceAction);
      if (selfDestructAction !== null) actions.push(selfDestructAction);
      return actions;
    }
    case GameStatus.Ended:
      return [
        createSelectMvpAction(input),
        buildResetToLobbyAction({
          category: 'host',
          confirmation: input.hostControlConfirmations.restart,
          submit: (actionKey) => input.onHostControl('restart', actionKey),
        }),
      ];
    case GameStatus.Assigned: {
      if (input.isPlagueMode) return [];
      // Viewing progress lives on this action's blocked reason (the host
      // console caption): the phase's primary is the start action, held
      // disabled until every seated player has viewed their role. Once
      // all have viewed the reason clears; the phase then promotes to
      // Ready, whose start action is the same press.
      const beginGate = createViewingBeginGate({
        viewedCount: input.viewedCount,
        totalSeats: input.totalSeats,
        notViewedCopy: viewedProgressReason(
          input.viewedCount,
          input.totalSeats,
          WEREWOLF_VIEWED_NOUN,
        ),
      });
      return [
        buildStartGameAction({
          confirmation: input.hostControlConfirmations.startGame,
          submit: (actionKey) => input.onHostControl('startGame', actionKey),
          isEnabled: beginGate.isEnabled,
          disabledReason: beginGate.disabledReason,
        }),
      ];
    }
    case GameStatus.Ongoing:
      return [];
  }
}

/**
 * The host's declared task per status (room-shell-contract "Host Task").
 * Every key references a sheet action assembled in this module; the Day /
 * Ended flow steps come from panelFlow.ts.
 */
function createHostTask(input: WerewolfHostManagementInput): RoomHostTask | null {
  switch (input.roomStatus) {
    case GameStatus.Unseated:
    case GameStatus.Seated:
      return hostActionTask(HOST_ACTION_KEYS.assignRoles);
    case GameStatus.Assigned:
      if (input.isPlagueMode)
        return hostMessageTask(
          viewedProgressReason(input.viewedCount, input.totalSeats, WEREWOLF_VIEWED_NOUN),
        );
      // The task is the start; its action carries the viewing gate reason.
      return hostActionTask(HOST_ACTION_KEYS.startGame);
    case GameStatus.Ready:
      return input.isPlagueMode
        ? hostMessageTask('黑死病模式 · 请房主主持后续流程')
        : hostActionTask(HOST_ACTION_KEYS.startGame);
    case GameStatus.Ongoing:
      // The night runs on player actions; the host only scaffolds bots.
      return input.canMarkAllBotsGroupConfirmed
        ? hostMessageTask('有机器人尚未确认本步信息', {
            escapeActionKey: 'mark-bots-confirmed',
          })
        : null;
    case GameStatus.Day: {
      // Dawn: announcing the night result and running the election are
      // both the host's legitimate next moves, and during a speech a
      // wolf may self-destruct at any moment — the host must end the
      // election on the spot. Every move that applies right now is one
      // equal choice on the card. Review grants are available through the
      // election once the host has confirmed the night info.
      // Vote counts stay in the HUD, not the host task.
      const flow = {
        roomStatus: input.roomStatus,
        progress: input.panelFlow,
        reviewShared: input.isReviewShared,
      };
      const infoPending = resolvePanelFlowCurrentStep(flow) === 'lastNightInfo';
      const election = input.sheriffElection;
      const electionMoves: string[] = [];
      if (
        election !== null &&
        election.view.phase !== 'completed' &&
        election.view.canAdvance &&
        election.view.advanceLabel !== null
      ) {
        electionMoves.push('sheriff-advance');
      }
      if (
        election !== null &&
        (election.view.phase === 'candidateSpeech' ||
          election.view.phase === 'runoffSpeech' ||
          election.view.phase === 'firstVote' ||
          election.view.phase === 'runoffVote')
      ) {
        electionMoves.push('sheriff-self-destruct');
      }
      const moves = infoPending
        ? [...electionMoves, PANEL_FLOW_ACTION_KEYS.lastNightInfo]
        : electionMoves;
      if (election !== null && election.view.phase !== 'completed') {
        moves.push(PANEL_FLOW_ACTION_KEYS.grantReview);
      }
      // The election's own advance comes first, so it is the filled key (moves[0]); the rest are
      // equal moves beside it.
      const [first, ...others] = moves;
      if (first === undefined) return null;
      return hostMovesTask([
        { actionKey: first, standing: 'awaited' },
        ...others.map((actionKey) => ({ actionKey, standing: 'available' as const })),
      ]);
    }
    case GameStatus.Ended: {
      const flow = {
        roomStatus: input.roomStatus,
        progress: input.panelFlow,
        reviewShared: input.isReviewShared,
      };
      switch (resolvePanelFlowCurrentStep(flow)) {
        case 'lastNightInfo':
          return hostActionTask(PANEL_FLOW_ACTION_KEYS.lastNightInfo);
        // Step 2: the grant is awaited (the review stays locked until a seat is granted), restart
        // beside it. Step 3: nothing is awaited; grant again or restart, both secondary. The review
        // itself is every viewer's lookup, never a host move (design §14.3).
        case 'grantReview':
          return hostMovesTask([
            { actionKey: HOST_ACTION_KEYS.restart, standing: 'available' },
            { actionKey: PANEL_FLOW_ACTION_KEYS.grantReview, standing: 'awaited' },
          ]);
        case 'closing':
        case null:
          return hostMovesTask([
            { actionKey: PANEL_FLOW_ACTION_KEYS.grantReview, standing: 'available' },
            { actionKey: HOST_ACTION_KEYS.restart, standing: 'available' },
          ]);
      }
    }
  }
}

function createRoomManagementActions(input: WerewolfHostManagementInput): RoomHostAction[] {
  const actions: RoomHostAction[] = [];
  if (input.capabilities.canConfigureGame.isAllowed) {
    actions.push(
      buildRoomConfigAction({
        onPress: input.capabilities.canConfigureGame.execute,
      }),
    );
  }
  if (input.capabilities.canFillBots.isAllowed) {
    actions.push(buildFillBotsAction({ submit: input.capabilities.canFillBots.execute }));
  }
  if (input.capabilities.canClearSeats.isAllowed) {
    actions.push(buildClearSeatsAction({ submit: input.capabilities.canClearSeats.execute }));
  }
  return actions;
}

function createToolActions(input: WerewolfHostManagementInput): RoomHostAction[] {
  const actions: RoomHostAction[] = [];
  const canOpenMusicSettings =
    !input.isAudioPlaying &&
    (input.roomStatus === GameStatus.Unseated ||
      input.roomStatus === GameStatus.Seated ||
      input.roomStatus === GameStatus.Assigned ||
      input.roomStatus === GameStatus.Ready);
  if (canOpenMusicSettings) {
    actions.push(buildMusicSettingsAction({ onPress: input.onMusicSettings }));
  }
  if (input.canMarkAllBotsViewed) {
    actions.push(
      buildMarkBotsViewedAction({
        viewedNoun: '身份',
        submit: input.onMarkAllBotsViewed,
      }),
    );
  }
  if (input.canMarkAllBotsGroupConfirmed) {
    actions.push(
      buildCommandHostAction(
        {
          key: 'mark-bots-confirmed',
          label: '标记机器人已确认',
          icon: 'checkmark-done-outline',
          category: 'host',
          testID: TESTIDS.roomMarkBotsConfirmedButton,
          confirmation: { title: '标记机器人已确认？', body: '将为本阶段的机器人确认信息。' },
        },
        input.onMarkAllBotsGroupConfirmed,
      ),
    );
  }
  return actions;
}

/** 查看昨夜死讯: its key is also a member of the 昨夜信息 action group. */
const LAST_NIGHT_DEATHS_KEY = 'last-night-deaths';

function createPostGameActions(input: WerewolfHostManagementInput): RoomHostAction[] {
  if (input.roomStatus !== GameStatus.Day && input.roomStatus !== GameStatus.Ended) return [];
  const grantDescriptor = {
    key: PANEL_FLOW_ACTION_KEYS.grantReview,
    label: '授权查看复盘',
    icon: 'people-outline',
    category: 'host',
    testID: TESTIDS.shareReviewButton,
  } as const;
  // 先问再看：昨夜信息在竞选还能受影响时提醒一句，终局后这句没有意义。
  const lastNightBody =
    input.roomStatus === GameStatus.Ended ? undefined : '昨夜信息可能影响警长竞选。';
  // Once last night's info is confirmed, viewing it sends nothing, so the key is an open key;
  // before that, the key asks by showing the info and its 知道了 confirms it (a submit key).
  const lastNightPress = (show: () => void): RoomHostPress =>
    input.panelFlow.lastNightInfoConfirmed
      ? { kind: 'open', onPress: show }
      : { kind: 'submit', ...input.lastNightConfirmation };
  const announcementActions: RoomHostAction[] =
    input.announcements.length === 0
      ? []
      : [
          buildHostPressAction(
            {
              key: LAST_NIGHT_DEATHS_KEY,
              label: '查看昨夜死讯',
              icon: 'moon-outline',
              category: 'resource',
              testID: TESTIDS.lastNightDeathsButton,
              confirmation: viewConfirmation('查看昨夜死讯', lastNightBody),
            },
            lastNightPress(input.onLastNightDeaths),
          ),
          ...input.announcements.map((announcement) =>
            buildEnabledHostAction(
              {
                key: `last-night-announcement:${announcement.key}`,
                label: `查看${announcement.title}（${announcement.timingLabel}）`,
                icon: 'information-circle-outline',
                category: 'resource',
                testID: TESTIDS.werewolfAnnouncementButton(announcement.key),
                confirmation: viewConfirmation(`查看${announcement.title}`),
              },
              () => input.onAnnouncement(announcement),
            ),
          ),
        ];
  return [
    // 昨夜信息：未确认时是房主这一步的事（「查看昨夜信息」）；确认后进查阅栏的记录位（「昨夜信息」）。
    buildRoundRecordHostAction({
      key: PANEL_FLOW_ACTION_KEYS.lastNightInfo,
      label: input.panelFlow.lastNightInfoConfirmed ? '昨夜信息' : '查看昨夜信息',
      cellLabel: '昨夜信息',
      icon: 'moon-outline',
      testID: TESTIDS.lastNightInfoButton,
      confirmation: viewConfirmation('查看昨夜信息', lastNightBody),
      hasSettledRecord: input.panelFlow.lastNightInfoConfirmed,
      press: lastNightPress(input.onLastNightInfo),
    }),
    input.panelFlow.lastNightInfoConfirmed
      ? buildEnabledHostAction(grantDescriptor, input.onGrantReviewAccess)
      : { ...grantDescriptor, press: { kind: 'blocked', reason: '请先查看昨夜信息' } },
    ...announcementActions,
  ];
}

function createDangerActions(input: WerewolfHostManagementInput): RoomHostAction[] {
  const canRestart =
    input.roomStatus === GameStatus.Assigned ||
    input.roomStatus === GameStatus.Ready ||
    input.roomStatus === GameStatus.Ongoing ||
    input.roomStatus === GameStatus.Day;
  if (!canRestart) return [];
  return [
    buildResetToLobbyAction({
      category: 'danger',
      confirmation: input.hostControlConfirmations.restart,
      submit: (actionKey) => input.onHostControl('restart', actionKey),
    }),
  ];
}

/**
 * No host-management action is exempt from the audio playback lock.
 * An action counts as read-only only when it sends no server command,
 * writes no panel-flow progress and starts no review capture or
 * share; every action assembled here fails that test — the review
 * tools advance the panel flow on confirm/open — and identity
 * viewing lives on the bottom panel, not in this model.
 */
const AUDIO_LOCK_EXEMPT_ACTION_KEYS: ReadonlySet<string> = new Set();

/** Build the complete Host-only command surface from current room facts. Host gating belongs to the shell factory. */
export function createWerewolfHostManagement(
  input: WerewolfHostManagementInput,
): RoomHostManagementModel {
  const actions = [
    ...createCurrentFlowActions(input),
    ...createRoomManagementActions(input),
    ...createPostGameActions(input),
    ...createToolActions(input),
    ...createDangerActions(input),
  ];

  if (actions.length === 0) {
    throw new Error('Werewolf Host management must expose at least one action');
  }
  const election = input.sheriffElection?.view;
  const sheriffAdvancePending =
    input.roomStatus === GameStatus.Day &&
    election !== undefined &&
    (election.phase === 'registration' ||
      election.phase === 'candidateSpeech' ||
      election.phase === 'runoffSpeech') &&
    election.canAdvance &&
    election.advanceLabel !== null;
  const endedPendingKeys =
    input.roomStatus !== GameStatus.Ended
      ? []
      : !input.panelFlow.lastNightInfoConfirmed
        ? [PANEL_FLOW_ACTION_KEYS.lastNightInfo]
        : !input.isReviewShared
          ? [PANEL_FLOW_ACTION_KEYS.grantReview]
          : [];
  return applyAudioPlaybackLock(
    {
      task: createHostTask(input),
      actions,
      ...(input.announcements.length > 0 &&
      (input.roomStatus === GameStatus.Day || input.roomStatus === GameStatus.Ended)
        ? {
            group: {
              actionKey: PANEL_FLOW_ACTION_KEYS.lastNightInfo,
              actionKeys: [
                LAST_NIGHT_DEATHS_KEY,
                ...input.announcements.map(
                  (announcement) => `last-night-announcement:${announcement.key}`,
                ),
              ],
            },
          }
        : {}),
      ...(input.roomStatus === GameStatus.Unseated || input.roomStatus === GameStatus.Seated
        ? { pendingActionKeys: [HOST_ACTION_KEYS.assignRoles] }
        : input.roomStatus === GameStatus.Assigned
          ? {
              pendingActionKeys:
                input.isPlagueMode || input.hasUnviewedOwnRole ? [] : [HOST_ACTION_KEYS.startGame],
            }
          : input.roomStatus === GameStatus.Ready
            ? { pendingActionKeys: input.isPlagueMode ? [] : [HOST_ACTION_KEYS.startGame] }
            : input.roomStatus === GameStatus.Day
              ? { pendingActionKeys: sheriffAdvancePending ? ['sheriff-advance'] : [] }
              : input.roomStatus === GameStatus.Ended
                ? { pendingActionKeys: endedPendingKeys }
                : { pendingActionKeys: [] }),
    },
    { isAudioPlaying: input.isAudioPlaying, exemptActionKeys: AUDIO_LOCK_EXEMPT_ACTION_KEYS },
  );
}
