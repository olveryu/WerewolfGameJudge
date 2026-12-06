import { AUDIO_PLAYBACK_LOCK_REASON } from '@/features/room/model/audioPlaybackLock';
import { COMMAND_IN_FLIGHT_REASON, type RoomPlayerAction } from '@/features/room/model/RoomAction';
import { buildReviewBottomButton } from '@/features/room/review/roomReviewActions';
import {
  createSheriffElectionPlayerActions,
  hasSheriffSettledRecord,
} from '@/games/werewolf/room/day/sheriffElectionPlayerActions';
import type { SheriffElectionViewModel } from '@/games/werewolf/room/day/sheriffElectionViewModel';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import {
  assertRoomKeyKind,
  pressRoomKey,
  readyRoomKeyPress,
  roomKeyState,
} from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

const BASE_VIEW: SheriffElectionViewModel = {
  phase: 'registration',
  phaseTitle: '报名上警',
  phaseDescription: '玩家可报名',
  candidateRecords: null,
  speakingInstruction: null,
  voteProgress: null,
  myBallot: null,
  candidateOptions: [],
  completedRounds: [],
  finalResult: null,
  canRegister: false,
  canCancelRegistration: false,
  canWithdraw: false,
  canVote: false,
  canAdvance: false,
  advanceLabel: null,
};

function createElection(
  view: Partial<SheriffElectionViewModel>,
  overrides: Partial<SheriffElectionPanelModel> = {},
): SheriffElectionPanelModel {
  return {
    view: { ...BASE_VIEW, ...view },
    remainingSeconds: null,
    register: vi.fn(async () => undefined),
    cancelRegistration: vi.fn(async () => undefined),
    withdraw: vi.fn(async () => undefined),
    vote: vi.fn(async () => undefined),
    voteKey: () => ({ key: 'sheriff-vote', label: '投票', action: vi.fn(async () => undefined) }),
    advance: vi.fn(async () => undefined),
    endBySelfDestruct: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

const ROOM_TOOLS: readonly RoomPlayerAction[] = [
  {
    key: 'viewRole',
    label: '查看身份',
    audience: 'participant',
    icon: 'eye-outline',
    category: 'resource',
    standing: 'available',
    press: { kind: 'open', onPress: vi.fn() },
  },
  // A Day personal view (蒙面人「查看负伤状态」) as createWerewolfStepActionList builds it.
  {
    key: 'personalDaytimeView:maskedMan',
    label: '查看负伤状态',
    audience: 'participant',
    icon: 'eye-outline',
    category: 'player',
    standing: 'emphasized',
    press: { kind: 'open', onPress: vi.fn() },
  },
];

describe('createSheriffElectionPlayerActions', () => {
  it('projects the identity action as a labelled icon tool', () => {
    const identityAction = ROOM_TOOLS[0];
    assertRoomKeyKind(identityAction, 'ready');
    const dock = createSheriffElectionPlayerActions({
      election: createElection({ canRegister: true }),
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    const identity = dock.actions.find((action) => action.key === 'viewRole');
    expect(identity).toMatchObject({
      key: 'viewRole',
      label: '查看身份',
      press: { kind: 'open' },
    });
    expect(identity).toHaveProperty('icon', 'eye-outline');
    assertRoomKeyKind(identity, 'ready');
    pressRoomKey(identity);
    expect(readyRoomKeyPress(identityAction)).toHaveBeenCalledTimes(1);
  });

  it('keeps the personal action without projecting the host advance command', () => {
    const election = createElection({
      canRegister: true,
      canAdvance: true,
      advanceLabel: '结束报名',
    });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    const personalAction = dock.actions.find((action) => action.key === 'sheriff-register');
    expect(personalAction).toMatchObject({
      key: 'sheriff-register',
      label: '报名上警',
    });
    // The election command leads; the room's own actions follow as declared, none dropped.
    expect(dock.actions.map((action) => action.key)).toEqual([
      'sheriff-register',
      'viewRole',
      'personalDaytimeView:maskedMan',
      'sheriff-details',
    ]);
    assertRoomKeyKind(personalAction, 'ready');
    expect(personalAction.confirmation).toEqual({ title: '报名上警？' });
    pressRoomKey(personalAction);
    expect(election.register).toHaveBeenCalledTimes(1);
    expect(election.register).toHaveBeenCalledWith('sheriff-register');
    expect(election.advance).not.toHaveBeenCalled();
  });

  it.each([
    ['canCancelRegistration', 'cancelRegistration', { title: '撤回报名？' }],
    ['canWithdraw', 'withdraw', { title: '退水？', body: '退水后将退出本次警长竞选。' }],
  ] as const)(
    'declares the %s confirmation and dispatches on press',
    (availability, action, expected) => {
      const election = createElection({ [availability]: true });
      const dock = createSheriffElectionPlayerActions({
        election,
        roomTools: ROOM_TOOLS,
        isAudioPlaying: false,
        openDetails: vi.fn(),
        openVote: vi.fn(),
      });
      const personalAction = dock.actions.find((entry) => entry.key.startsWith('sheriff-'));
      assertRoomKeyKind(personalAction, 'ready');
      expect(personalAction.confirmation).toEqual(expected);
      pressRoomKey(personalAction);
      expect(election[action]).toHaveBeenCalledOnce();
    },
  );

  it('shows a waiting message when only Host advancement is available', () => {
    const election = createElection({
      phase: 'candidateSpeech',
      canAdvance: true,
      advanceLabel: '结束发言',
    });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(dock.actions.map((action) => action.key)).toEqual([
      'viewRole',
      'personalDaytimeView:maskedMan',
      'sheriff-details',
    ]);
    expect(dock.message).toBe('按顺序发言中');
  });

  it('keeps the cancellation action after registration', () => {
    const election = createElection({
      canCancelRegistration: true,
      canAdvance: true,
      advanceLabel: '结束报名',
    });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(
      dock.actions.find((action) => action.key === 'sheriff-cancel-registration'),
    ).toMatchObject({
      key: 'sheriff-cancel-registration',
      label: '撤回报名',
    });
  });

  it('does not mix Host advancement progress into the personal dock', () => {
    const election = createElection({
      canAdvance: true,
      advanceLabel: '结束报名',
    });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(dock.actions.map((action) => action.key)).toEqual([
      'viewRole',
      'personalDaytimeView:maskedMan',
      'sheriff-details',
    ]);
    expect(dock.message).toBe('报名进行中');
  });

  it('uses the personal action as the player primary command', () => {
    const election = createElection({ canCancelRegistration: true });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(
      dock.actions.find((action) => action.key === 'sheriff-cancel-registration'),
    ).toMatchObject({
      key: 'sheriff-cancel-registration',
      label: '撤回报名',
    });
  });

  it('presents withdrawal as a game action', () => {
    const election = createElection({ canWithdraw: true });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(dock.actions.find((action) => action.key === 'sheriff-withdraw')).toMatchObject({
      key: 'sheriff-withdraw',
      label: '退水',
    });
  });

  it('opens the vote dialog from the vote action, never the details', () => {
    const openDetails = vi.fn();
    const openVote = vi.fn();
    const election = createElection({
      phase: 'firstVote',
      canVote: true,
      myBallot: { kind: 'notSubmitted' },
      voteProgress: { submittedCount: 0, eligibleCount: 2, pendingSeats: [0, 1] },
    });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails,
      openVote,
    });

    const voteAction = dock.actions.find((action) => action.key === 'sheriff-open-vote');
    expect(voteAction).toMatchObject({
      key: 'sheriff-open-vote',
      label: '选择投票',
      standing: 'awaited',
      opensDialog: true,
    });
    assertRoomKeyKind(voteAction, 'ready');
    pressRoomKey(voteAction);
    expect(openVote).toHaveBeenCalledTimes(1);
    expect(openDetails).not.toHaveBeenCalled();
    expect(election.vote).not.toHaveBeenCalled();
  });

  it.each([{ kind: 'abstained' }, { kind: 'candidate', seat: 1 }] as const)(
    'does not mark an already submitted ballot as pending',
    (myBallot) => {
      const dock = createSheriffElectionPlayerActions({
        election: createElection({ phase: 'firstVote', canVote: true, myBallot }),
        roomTools: ROOM_TOOLS,
        isAudioPlaying: false,
        openDetails: vi.fn(),
        openVote: vi.fn(),
      });
      expect(dock.actions.find((action) => action.key === 'sheriff-open-vote')?.standing).toBe(
        'available',
      );
    },
  );

  it('retains an authorized player night-review action while voting', () => {
    const openNightReview = vi.fn();
    const dock = createSheriffElectionPlayerActions({
      election: createElection({
        phase: 'firstVote',
        canVote: true,
        myBallot: { kind: 'notSubmitted' },
        voteProgress: { submittedCount: 0, eligibleCount: 2, pendingSeats: [0, 1] },
      }),
      roomTools: [
        ...ROOM_TOOLS,
        buildReviewBottomButton({ isEnabled: true, onPress: openNightReview }),
      ],
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    const review = dock.actions.find((action) => action.key === 'review');
    expect(review).toMatchObject({
      key: 'review',
      label: '本局复盘',
      press: { kind: 'open' },
      testID: TESTIDS.roomReviewOpenButton,
    });
    assertRoomKeyKind(review, 'ready');
    pressRoomKey(review);
    expect(openNightReview).toHaveBeenCalledTimes(1);
  });

  it('carries the disabled review of an ungranted seat, with its reason, into the trailing tool', () => {
    const dock = createSheriffElectionPlayerActions({
      election: createElection({
        phase: 'firstVote',
        canVote: true,
        myBallot: { kind: 'notSubmitted' },
        voteProgress: { submittedCount: 0, eligibleCount: 2, pendingSeats: [0, 1] },
      }),
      roomTools: [
        ...ROOM_TOOLS,
        buildReviewBottomButton({ isEnabled: false, disabledReason: '房主尚未向你开放复盘' }),
      ],
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(dock.actions.find((action) => action.key === 'review')).toEqual({
      key: 'review',
      label: '本局复盘',
      audience: 'anyone',
      icon: 'document-text-outline',
      category: 'resource',
      standing: 'available',
      slot: expect.objectContaining({ kind: 'review' }) as unknown,
      testID: TESTIDS.roomReviewOpenButton,
      opensDialog: true,
      press: { kind: 'blocked', reason: '房主尚未向你开放复盘' },
    });
  });

  it('passes the review through to the lookup bar for every viewer, the host included', () => {
    const dock = createSheriffElectionPlayerActions({
      election: createElection({
        phase: 'firstVote',
        canVote: true,
        myBallot: { kind: 'notSubmitted' },
        voteProgress: { submittedCount: 0, eligibleCount: 2, pendingSeats: [0, 1] },
      }),
      roomTools: [...ROOM_TOOLS, buildReviewBottomButton({ isEnabled: true, onPress: vi.fn() })],
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(dock.actions.find((action) => action.key === 'review')?.slot?.kind).toBe('review');
    expect(dock.actions.find((action) => action.key === 'viewRole')).toBeDefined();
  });

  it('locks the registration command while narration audio plays', () => {
    const election = createElection({ canRegister: true });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: true,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    const action = dock.actions.find((entry) => entry.key === 'sheriff-register');
    expect(action).toMatchObject({
      key: 'sheriff-register',
      label: '报名上警',
      press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
    });
    expect(roomKeyState(action)).not.toHaveProperty('onPress');
    expect(election.register).not.toHaveBeenCalled();
  });

  it('locks the cancellation and withdrawal commands while narration audio plays', () => {
    const cancelDock = createSheriffElectionPlayerActions({
      election: createElection({ canCancelRegistration: true }),
      roomTools: ROOM_TOOLS,
      isAudioPlaying: true,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });
    const cancel = cancelDock.actions.find(
      (action) => action.key === 'sheriff-cancel-registration',
    );
    expect(cancel).toMatchObject({
      key: 'sheriff-cancel-registration',
      press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
    });
    expect(roomKeyState(cancel)).not.toHaveProperty('onPress');

    const withdrawDock = createSheriffElectionPlayerActions({
      election: createElection({ canWithdraw: true }),
      roomTools: ROOM_TOOLS,
      isAudioPlaying: true,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });
    const withdraw = withdrawDock.actions.find((action) => action.key === 'sheriff-withdraw');
    expect(withdraw).toMatchObject({
      key: 'sheriff-withdraw',
      press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
    });
    expect(roomKeyState(withdraw)).not.toHaveProperty('onPress');
  });

  it('locks the vote command while narration audio plays', () => {
    const openDetails = vi.fn();
    const openVote = vi.fn();
    const dock = createSheriffElectionPlayerActions({
      election: createElection({
        phase: 'firstVote',
        canVote: true,
        myBallot: { kind: 'notSubmitted' },
        voteProgress: { submittedCount: 0, eligibleCount: 2, pendingSeats: [0, 1] },
      }),
      roomTools: ROOM_TOOLS,
      isAudioPlaying: true,
      openDetails,
      openVote,
    });

    const vote = dock.actions.find((action) => action.key === 'sheriff-open-vote');
    expect(vote).toMatchObject({
      key: 'sheriff-open-vote',
      press: { kind: 'blocked', reason: AUDIO_PLAYBACK_LOCK_REASON },
    });
    expect(roomKeyState(vote)).not.toHaveProperty('onPress');
    expect(openVote).not.toHaveBeenCalled();
    expect(openDetails).not.toHaveBeenCalled();
  });

  it('keeps the audio reason over the in-flight look when its command runs during audio', () => {
    const election = createElection({ canRegister: true });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: true,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    const action = dock.actions.find((entry) => entry.key === 'sheriff-register');
    // The game's own reason is what the key says; the group's flight never overrides it.
    expect(roomKeyState(action, { inFlight: true, pendingKey: 'sheriff-register' })).toEqual({
      kind: 'blocked',
      reason: AUDIO_PLAYBACK_LOCK_REASON,
    });
  });

  it('holds the election command while another room command is in flight', () => {
    const election = createElection({ canRegister: true });
    const dock = createSheriffElectionPlayerActions({
      election,
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(
      roomKeyState(
        dock.actions.find((entry) => entry.key === 'sheriff-register'),
        { inFlight: true, pendingKey: 'restart' },
      ),
    ).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  it('keeps the read-only identity tool available while the command is audio-locked', () => {
    const onViewRole = vi.fn();
    const dock = createSheriffElectionPlayerActions({
      election: createElection({ canRegister: true }),
      roomTools: [
        {
          key: 'viewRole',
          label: '查看身份',
          audience: 'participant',
          category: 'resource',
          standing: 'available',
          press: { kind: 'open', onPress: onViewRole },
        },
      ],
      isAudioPlaying: true,
      openDetails: vi.fn(),
      openVote: vi.fn(),
    });

    expect(
      roomKeyState(dock.actions.find((action) => action.key === 'sheriff-register'))?.kind,
    ).toBe('blocked');
    const identity = dock.actions.find((action) => action.key === 'viewRole');
    expect(roomKeyState(identity)?.kind).toBe('ready');
    assertRoomKeyKind(identity, 'ready');
    pressRoomKey(identity);
    expect(onViewRole).toHaveBeenCalledTimes(1);
  });

  it('stands the election’s details beside the personal action as a record that opens them', () => {
    const openDetails = vi.fn();
    const dock = createSheriffElectionPlayerActions({
      election: createElection({}),
      roomTools: ROOM_TOOLS,
      isAudioPlaying: false,
      openDetails,
      openVote: vi.fn(),
    });
    const details = dock.actions.find((action) => action.key === 'sheriff-details');
    expect(details).toMatchObject({
      label: '警长详情',
      audience: 'anyone',
      category: 'player',
      standing: 'available',
      slot: expect.objectContaining({ kind: 'record', hasSettledRecord: false }) as unknown,
      opensDialog: true,
      testID: TESTIDS.sheriffDetailsButton,
    });
    assertRoomKeyKind(details, 'ready');
    pressRoomKey(details);
    expect(openDetails).toHaveBeenCalledTimes(1);
  });

  it('opens the details once a round has settled, never on the round still being voted', () => {
    // 用户 2026-12-05 19:46: the runoff speeches may read the settled first round.
    const firstRound = {
      key: 'first',
      title: '首轮投票',
      perCandidate: [
        { seat: 0, votes: 1, voterSeats: [3] },
        { seat: 1, votes: 1, voterSeats: [4] },
      ],
      abstainingSeats: [],
    } as const;
    expect(hasSheriffSettledRecord(createElection({ phase: 'firstVote' }))).toBe(false);
    expect(
      hasSheriffSettledRecord(
        createElection({ phase: 'runoffSpeech', completedRounds: [firstRound] }),
      ),
    ).toBe(true);
    expect(
      hasSheriffSettledRecord(
        createElection({ phase: 'runoffVote', completedRounds: [firstRound] }),
      ),
    ).toBe(true);
    expect(hasSheriffSettledRecord(createElection({ phase: 'completed' }))).toBe(true);
  });
});
