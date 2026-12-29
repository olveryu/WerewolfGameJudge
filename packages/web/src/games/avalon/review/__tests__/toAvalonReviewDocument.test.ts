/**
 * toAvalonReviewDocument: the ended view model as review data — the
 * verdict and the accusation, the quest score, every identity by side,
 * the table configuration, the lady checks on 9/10-seat tables with
 * their unoccurred reasons, and one railed group per started quest.
 * The AvalonReviewOverlay render assertions, carried over as data.
 */

import type {
  AvalonProposalRecordView,
  AvalonRoleId,
  AvalonRoundRecordView,
  AvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';

import landscape from '@/assets/game-art/avalon.webp';
import ballot from '@/assets/journal/ballot.webp';
import type { ReviewBlock, RoomReviewDocument } from '@/features/room/review/types';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../../assets/avalonVoteImages';
import { toAvalonReviewDocument } from '../toAvalonReviewDocument';

const ROLES_5: readonly AvalonRoleId[] = [
  'merlin',
  'percival',
  'loyalServant',
  'morgana',
  'assassin',
];

const ROLES_10: readonly AvalonRoleId[] = [
  'merlin',
  'percival',
  'loyalServant',
  'loyalServant',
  'loyalServant',
  'loyalServant',
  'morgana',
  'assassin',
  'oberon',
  'mordred',
];

function seatsFor(roles: readonly (AvalonRoleId | null)[]): AvalonViewModel['seats'] {
  return roles.map((role, seat) => ({
    seat,
    displayName: `玩家${seat + 1}`,
    isBot: false,
    isLeader: false,
    role,
  }));
}

function proposal(
  leaderSeat: number,
  teamSeats: readonly number[],
  votes: { readonly approve: number; readonly reject: number; readonly abstain?: number },
): AvalonProposalRecordView {
  return {
    leaderSeat,
    teamSeats,
    ballots: null,
    approveCount: votes.approve,
    rejectCount: votes.reject,
    abstainCount: votes.abstain ?? 0,
    approved: votes.approve > votes.reject,
    automatic: false,
  };
}

function roundRecord(
  round: AvalonRoundRecordView['round'],
  proposals: readonly AvalonProposalRecordView[],
  closing: Pick<AvalonRoundRecordView, 'quest' | 'vetoEnded'>,
): AvalonRoundRecordView {
  return { round, proposals, ...closing, questProgress: null, currentProposal: null };
}

const SUCCESS_ROUND_1 = roundRecord(1, [proposal(0, [0, 1], { approve: 4, reject: 1 })], {
  quest: { result: 'success', successCount: 2, failCount: 0 },
  vetoEnded: false,
});

const FAIL_ROUND_2 = roundRecord(
  2,
  [
    proposal(1, [1, 2, 3], { approve: 2, reject: 3 }),
    proposal(2, [2, 3, 4], { approve: 3, reject: 2 }),
  ],
  { quest: { result: 'fail', successCount: 2, failCount: 1 }, vetoEnded: false },
);

/** Quest three cut short: one rejected proposal, then the assassin struck. */
const INTERRUPTED_ROUND_3 = roundRecord(3, [proposal(3, [0, 3], { approve: 1, reject: 4 })], {
  quest: null,
  vetoEnded: false,
});

/** A five-seat game the assassin ended during quest three by striking Merlin early. */
function endedViewModel(overrides: Partial<AvalonViewModel> = {}): AvalonViewModel {
  return {
    phase: 'ended',
    mySeat: null,
    myRole: null,
    seats: seatsFor(ROLES_5),
    leaderSeat: 3,
    nightStep: null,
    evilPeers: null,
    merlinSees: null,
    percivalSees: null,
    nightConfirmed: false,
    step: null,
    hasViewedRole: false,
    unviewedRoleSeats: [],
    requiredSize: null,
    preselectedSeats: null,
    proposedSeats: null,
    teamSeats: null,
    myBallot: null,
    pendingVoteSeats: null,
    pendingPlaySeats: null,
    ballots: null,
    voteCounts: null,
    myPlay: null,
    questResults: ['success', 'fail'],
    questHistory: [],
    roundHistory: [SUCCESS_ROUND_1, FAIL_ROUND_2, INTERRUPTED_ROUND_3],
    lady: null,
    ladyCheckResult: null,
    ladyHistory: [],
    isAssassin: false,
    canEarlyStrike: false,
    accusedSeat: 0,
    winner: 'evil',
    endReason: 'earlyAssassinationHit',
    rejectStreak: 0,
    vetoLimit: 5,
    voteMode: 'secret',
    playerCount: 5,
    lastVoteResult: null,
    ...overrides,
  };
}

/** The same game on a ten-seat public-vote table: 10 号 checked 7 号 (莫甘娜) after quest two. */
function ladyTableViewModel(overrides: Partial<AvalonViewModel> = {}): AvalonViewModel {
  return endedViewModel({
    seats: seatsFor(ROLES_10),
    playerCount: 10,
    voteMode: 'public',
    ladyHistory: [{ afterRound: 2, holderSeat: 9, targetSeat: 6 }],
    ...overrides,
  });
}

function build(viewModel: AvalonViewModel): RoomReviewDocument {
  return toAvalonReviewDocument({
    viewModel,
    avatarForSeat: (seat) => ({ seed: `player-${seat}`, url: null }),
    roomCode: '1234',
    gameSequence: 2,
  });
}

function blocksOf(document: RoomReviewDocument): readonly ReviewBlock[] {
  const [page] = document.pages;
  if (page === undefined) throw new Error('expected a page');
  return page.blocks;
}

function blockOf<TKind extends ReviewBlock['kind']>(
  document: RoomReviewDocument,
  kind: TKind,
): Extract<ReviewBlock, { readonly kind: TKind }> {
  const block = blocksOf(document).find(
    (candidate): candidate is Extract<ReviewBlock, { readonly kind: TKind }> =>
      candidate.kind === kind,
  );
  if (block === undefined) throw new Error(`expected a ${kind} block`);
  return block;
}

function sectionTitles(document: RoomReviewDocument): readonly string[] {
  return blocksOf(document).flatMap((block) => (block.kind === 'section' ? [block.title] : []));
}

const neutral = (text: string) => ({ kind: 'text', text, tone: 'neutral' });
const seatMedal = (seat: number, tone: 'good' | 'evil') => ({ seat, tone });

describe('toAvalonReviewDocument', () => {
  it('builds one page under the room masthead, numbered by the game', () => {
    const document = build(endedViewModel());
    expect(document).toMatchObject({
      roundKey: 'game-2',
      kicker: '阿瓦隆 · 第 2 局',
      fileStem: 'avalon-1234-2',
    });
    expect(document.pages).toHaveLength(1);
    expect(document.pages[0]).toMatchObject({ key: 'ended', label: null });
    expect(blocksOf(document).map((block) => block.kind)).toEqual([
      'section',
      'configuration',
      'facts',
      'hero',
      'stats',
      'section',
      'encounter',
      'section',
      'trail',
      'groups',
      'section',
      'roster',
    ]);
    expect(sectionTitles(document)).toEqual(['本局配置', '刺杀结局', '任务进程', '全员身份']);
  });

  it('shows the end reason and illustrates both sides of the accusation', () => {
    const hit = build(endedViewModel());
    expect(blockOf(hit, 'hero')).toMatchObject({
      kind: 'hero',
      headline: [{ kind: 'text', text: '坏人获胜' }],
      tone: 'evil',
      stamps: [],
      byline: '提前刺杀命中梅林',
      illustration: landscape,
    });
    expect(blockOf(hit, 'encounter')).toMatchObject({
      source: { seat: 4, portrait: { roleId: 'assassin' } },
      target: { seat: 0, portrait: { roleId: 'merlin' } },
      result: '命中',
    });
    const miss = endedViewModel({
      winner: 'good',
      endReason: 'earlyAssassinationMiss',
      accusedSeat: 2,
    });
    expect(blockOf(build(miss), 'hero')).toMatchObject({
      headline: [{ kind: 'text', text: '好人获胜' }],
      tone: 'good',
      byline: '提前刺杀失手',
    });
    expect(blockOf(build(miss), 'encounter')).toMatchObject({
      target: { seat: 2, portrait: { roleId: 'loyalServant' } },
      result: '未命中',
    });
  });

  it('reads the end-reason description when nobody was accused', () => {
    const threeFail = endedViewModel({ endReason: 'threeFail', accusedSeat: null });
    expect(blockOf(build(threeFail), 'hero')).toMatchObject({
      headline: [{ kind: 'text', text: '坏人获胜' }],
      byline: '三个任务失败',
    });
    const veto = endedViewModel({ endReason: 'vetoLimitReached', accusedSeat: null });
    expect(blockOf(build(veto), 'hero').byline).toBe('单轮连续否决达到上限');
  });

  it('scores the settled quests and counts every rejected proposal', () => {
    expect(blockOf(build(endedViewModel()), 'stats').items).toMatchObject([
      { label: '任务成功', value: '1', illustration: avalonVoteSuccessImage },
      { label: '任务失败', value: '1', illustration: avalonVoteFailImage },
      { label: '提案否决', value: '2', illustration: ballot },
    ]);
  });

  it('lists every identity with its name, its role and its side as the toned status', () => {
    const roster = blockOf(build(endedViewModel()), 'roster');
    expect(roster.columns).toBe(1);
    expect(roster.rows.map((row) => [row.seat, row.name, row.role, row.status])).toEqual([
      [0, '玩家1', '梅林', '好人'],
      [1, '玩家2', '派西维尔', '好人'],
      [2, '玩家3', '忠臣', '好人'],
      [3, '玩家4', '莫甘娜', '坏人'],
      [4, '玩家5', '刺客', '坏人'],
    ]);
    expect(roster.rows[0]).toMatchObject({ seatTone: 'good', statusTone: 'good', isOut: false });
    expect(roster.rows[4]).toMatchObject({ seatTone: 'evil', statusTone: 'evil', isOut: false });
    expect(roster.rows.map((row) => row.portrait?.roleId)).toEqual(ROLES_5);
  });

  it('states the table configuration with the board grouped by side', () => {
    expect(blockOf(build(endedViewModel()), 'facts').items).toMatchObject([
      { label: '暗投', value: '最多组队', counters: ['5'] },
      { label: '任务人数', counters: ['2', '3', '2', '3', '3'] },
      { label: '任务失败', value: '每轮有 1 张失败牌就失败' },
      { label: '湖仙', value: '不启用' },
    ]);
    expect(blockOf(build(endedViewModel()), 'configuration').sections).toMatchObject([
      { title: '坏人', items: [{ displayName: '莫甘娜' }, { displayName: '刺客' }] },
      {
        title: '好人',
        items: [{ displayName: '梅林' }, { displayName: '派西维尔' }, { displayName: '忠臣' }],
      },
    ]);
    expect(blockOf(build(ladyTableViewModel()), 'facts').items).toMatchObject([
      { label: '公投', value: '最多组队', counters: ['5'] },
      { label: '任务人数', counters: ['3', '4', '4', '5', '5'] },
      { label: '任务失败', value: '第 4 轮至少 2 张失败牌才失败，其余轮次 1 张就失败' },
      { label: '湖仙', value: '启用' },
    ]);
    expect(blockOf(build(ladyTableViewModel()), 'configuration').sections).toMatchObject([
      {
        title: '坏人',
        items: ['莫甘娜', '刺客', '奥伯伦', '莫德雷德'].map((displayName) => ({ displayName })),
      },
      {
        title: '好人',
        items: [
          { displayName: '梅林' },
          { displayName: '派西维尔' },
          { displayName: '忠臣', count: 4 },
        ],
      },
    ]);
  });

  it('groups every started quest: its closing as rail, tag and card count', () => {
    const { groups } = blockOf(build(endedViewModel()), 'groups');
    expect(
      groups.map((group) => ({
        title: group.title,
        railTone: group.railTone,
        tag: group.tag,
        footnote: group.footnote,
      })),
    ).toEqual([
      {
        title: '任务一',
        railTone: 'good',
        tag: { text: '任务成功', tone: 'good' },
        footnote: '2 成功 · 0 失败',
      },
      {
        title: '任务二',
        railTone: 'evil',
        tag: { text: '任务失败', tone: 'evil' },
        footnote: '2 成功 · 1 失败',
      },
      {
        title: '任务三',
        railTone: 'muted',
        tag: { text: '未完成', tone: 'muted' },
        footnote: '提前刺杀打断，无结算结果',
      },
    ]);
  });

  it('keeps actual anonymous cards separate from the overall round outcome', () => {
    const view = ladyTableViewModel({
      roundHistory: [
        roundRecord(4, [], {
          quest: { result: 'success', successCount: 4, failCount: 1 },
          vetoEnded: false,
        }),
      ],
    });
    const document = build(view);
    expect(blockOf(document, 'trail').items[3]?.illustration).toBe(avalonVoteSuccessImage);
    expect(blockOf(document, 'groups').groups[0]?.cards).toEqual({
      label: '匿名任务牌',
      images: [
        avalonVoteSuccessImage,
        avalonVoteSuccessImage,
        avalonVoteSuccessImage,
        avalonVoteSuccessImage,
        avalonVoteFailImage,
      ],
    });
  });

  it('rows each proposal: leader and team medals by side, the tally, the verdict', () => {
    const { groups } = blockOf(build(endedViewModel()), 'groups');
    expect(groups[1]?.rows).toMatchObject([
      {
        decision: {
          author: seatMedal(1, 'good'),
          members: [seatMedal(1, 'good'), seatMedal(2, 'good'), seatMedal(3, 'evil')],
          counts: [{ text: '赞成 2' }, { text: '反对 3' }],
          result: { text: '提案否决', tone: 'evil' },
        },
      },
      {
        decision: {
          author: seatMedal(2, 'good'),
          members: [seatMedal(2, 'good'), seatMedal(3, 'evil'), seatMedal(4, 'evil')],
          counts: [{ text: '赞成 3' }, { text: '反对 2' }],
          result: { text: '提案通过', tone: 'good' },
        },
      },
    ]);
  });

  it('closes a veto-ended quest as a failed team-up and tallies abstentions', () => {
    const rejected = proposal(1, [1, 2], { approve: 1, reject: 3, abstain: 1 });
    const vetoed = endedViewModel({
      questResults: [],
      roundHistory: [
        roundRecord(
          1,
          Array.from({ length: 5 }, () => rejected),
          { quest: null, vetoEnded: true },
        ),
      ],
      endReason: 'vetoLimitReached',
      accusedSeat: null,
    });
    const [group] = blockOf(build(vetoed), 'groups').groups;
    expect(group).toMatchObject({
      title: '任务一',
      railTone: 'evil',
      tag: { text: '组队失败', tone: 'evil' },
      footnote: '5 次否决达上限，本轮无任务',
    });
    expect(group?.rows).toHaveLength(5);
    expect(group?.rows[0]).toMatchObject({
      decision: { counts: [{ text: '赞成 1' }, { text: '反对 3' }, { text: '弃权 1' }] },
    });
    expect(blockOf(build(vetoed), 'stats').items[2]).toMatchObject({
      label: '提案否决',
      value: '5',
    });
  });

  it('shows the lady checks on a 9/10-seat table only, with the result and unoccurred reasons', () => {
    const document = build(ladyTableViewModel());
    expect(sectionTitles(document)).toEqual([
      '本局配置',
      '刺杀结局',
      '湖仙查验',
      '任务进程',
      '全员身份',
    ]);
    expect(blockOf(document, 'timeline').steps).toMatchObject([
      {
        title: '任务二后',
        tone: 'evil',
        transfer: {
          from: { seat: 9, name: '玩家10', avatar: { seed: 'player-9' } },
          to: { seat: 6, name: '玩家7', avatar: { seed: 'player-6' } },
          footer: { result: '坏人阵营' },
          summary: '10 号查验了 7 号（坏人）',
        },
      },
      { title: '任务三后', tone: 'muted', lines: [[neutral('未发生（提前刺杀打断）')]] },
      { title: '任务四后', tone: 'muted', lines: [[neutral('未发生（任务未开始）')]] },
    ]);
    // Identities are public in the review: the record's holder-only note never appears.
    expect(JSON.stringify(document)).not.toContain('查验结果仅当时的持有人可见');
    expect(sectionTitles(build(endedViewModel()))).not.toContain('湖仙查验');
  });

  it('names why a lady check never happened after a closing or veto-ended quest', () => {
    const successRound = (round: 2 | 3) =>
      roundRecord(round, [proposal(round, [round, 6, 7, 8], { approve: 6, reject: 4 })], {
        quest: { result: 'success', successCount: 4, failCount: 0 },
        vetoEnded: false,
      });
    // Quest three wins the third quest: the assassination follows, no lady check.
    const assassinated = ladyTableViewModel({
      questResults: ['success', 'success', 'success'],
      roundHistory: [SUCCESS_ROUND_1, successRound(2), successRound(3)],
      endReason: 'assassinationHit',
    });
    const [, afterQuestThree, afterQuestFour] = blockOf(build(assassinated), 'timeline').steps;
    expect(afterQuestThree?.lines).toEqual([[neutral('未发生（本轮结算后即终局，湖仙未进行）')]]);
    expect(afterQuestFour?.lines).toEqual([[neutral('未发生（任务未开始）')]]);
    const rejected = proposal(3, [3, 6, 7, 8], { approve: 4, reject: 6 });
    const vetoed = ladyTableViewModel({
      roundHistory: [
        SUCCESS_ROUND_1,
        FAIL_ROUND_2,
        roundRecord(
          3,
          Array.from({ length: 5 }, () => rejected),
          { quest: null, vetoEnded: true },
        ),
      ],
      endReason: 'vetoLimitReached',
      accusedSeat: null,
    });
    expect(blockOf(build(vetoed), 'timeline').steps[1]?.lines).toEqual([
      [neutral('未发生（否决达上限终局）')],
    ]);
  });

  it('omits the quest process when the assassin struck before any vote settled', () => {
    const document = build(endedViewModel({ questResults: [], roundHistory: [] }));
    expect(sectionTitles(document)).toEqual(['本局配置', '刺杀结局', '全员身份']);
    expect(blocksOf(document).map((block) => block.kind)).not.toContain('groups');
    expect(blockOf(document, 'stats').items[2]).toMatchObject({ label: '提案否决', value: '0' });
  });

  it('fails fast on a finished game missing a fact it must have', () => {
    expect(() =>
      build(
        endedViewModel({ seats: seatsFor(['merlin', 'percival', null, 'morgana', 'assassin']) }),
      ),
    ).toThrow('[FAIL-FAST] Avalon review seat 2 has no revealed role');
    expect(() => build(endedViewModel({ winner: null, endReason: null }))).toThrow(
      '[FAIL-FAST] Avalon ended instruction without winner',
    );
    expect(() => build(endedViewModel({ accusedSeat: 7 }))).toThrow(
      '[FAIL-FAST] Avalon review names seat 7 with no revealed role',
    );
    expect(() =>
      build(
        endedViewModel({
          seats: seatsFor(['merlin', 'percival', 'loyalServant', 'morgana', 'minion']),
        }),
      ),
    ).toThrow('[FAIL-FAST] Avalon review has no assassin seat');
  });
});
