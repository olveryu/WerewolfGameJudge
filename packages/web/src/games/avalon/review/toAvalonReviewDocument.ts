/**
 * The Avalon review document: one page — the verdict, the quest score,
 * every identity, the table's configuration, the lady-of-the-lake checks
 * on 9/10-seat tables, and every proposal of every quest that started.
 *
 * Facts come from the ended view model's public projection, where every
 * role is revealed, read through the room's own selectors and copy: the
 * ended instruction and end-reason copy for the verdict, the board info
 * sections for the role configuration, and the record copy the 对局记录
 * overlay renders for the lady checks and the rounds. Seat medals and
 * identity words wear their seat's side. A finished game missing a fact
 * it must have throws.
 */

import { getAvalonRoleDisplayName } from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_LADY_MIN_PLAYERS,
  AVALON_LADY_ROUNDS,
  type AvalonEndReason,
  type AvalonQuestRecord,
  type AvalonRoleId,
  type AvalonRoundRecordView,
  type AvalonSeatView,
  type AvalonViewModel,
  isAvalonEvilRole,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import landscape from '@/assets/game-art/avalon.webp';
import ballot from '@/assets/journal/ballot.webp';
import book from '@/assets/journal/book.webp';
import eye from '@/assets/journal/eye.webp';
import shield from '@/assets/journal/shield.webp';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import { reviewConfiguration } from '@/features/room/review/reviewConfiguration';
import type {
  ReviewBlock,
  ReviewFact,
  ReviewGroup,
  ReviewInline,
  ReviewRosterRow,
  ReviewTimelineStep,
  RoomReviewDocument,
} from '@/features/room/review/types';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../assets/avalonVoteImages';
import { getRolePortrait } from '../assets/roleAvatars';
import { getAvalonFactionDisplayName } from '../model/avalonRoleDisplay';
import { avalonQuestPlan } from '../questPlan';
import {
  AVALON_INTERRUPTED_LABEL,
  AVALON_INTERRUPTED_NOTE,
  AVALON_QUEST_RESULT_LABELS,
  AVALON_VETO_ENDED_LABEL,
  avalonDecision,
  avalonLadyTransfer,
  avalonPublicBallots,
  avalonRecordTrail,
  formatAvalonLadySkipped,
  formatAvalonVetoEndedNote,
  formatAvalonVoteMode,
} from '../room/avalonRecordCopy';
import { createAvalonBoardInfoSections } from '../room/avalonRoomAdapter';
import {
  AVALON_END_REASON_COPY,
  formatAvalonQuestLabel,
  resolveEndedInstruction,
} from '../room/policy/avalonInteractionPolicy';

const IDENTITIES_TITLE = '全员身份';
const CONFIG_TITLE = '本局配置';
const LADY_TITLE = '湖仙查验';
const QUESTS_TITLE = '任务进程';

type TextInline = Extract<ReviewInline, { readonly kind: 'text' }>;

/** Every seated player's revealed role, by seat. */
type RoleIndex = ReadonlyMap<number, AvalonRoleId>;

function plain(text: string): TextInline {
  return { kind: 'text', text, tone: 'neutral' };
}

/** Avalon's two sides are the report's good / evil tones. */
function sideTone(role: AvalonRoleId): 'evil' | 'good' {
  return isAvalonEvilRole(role) ? 'evil' : 'good';
}

function revealedRoles(seats: readonly AvalonSeatView[]): RoleIndex {
  return new Map(
    seats.map((seatView): readonly [number, AvalonRoleId] => {
      if (seatView.role === null) {
        throw new Error(`[FAIL-FAST] Avalon review seat ${seatView.seat} has no revealed role`);
      }
      return [seatView.seat, seatView.role];
    }),
  );
}

function roleAt(seat: number, roles: RoleIndex): AvalonRoleId {
  const role = roles.get(seat);
  if (role === undefined) {
    throw new Error(`[FAIL-FAST] Avalon review names seat ${seat} with no revealed role`);
  }
  return role;
}

function seatOfRole(role: AvalonRoleId, roles: RoleIndex): number {
  for (const [seat, candidate] of roles) {
    if (candidate === role) return seat;
  }
  throw new Error(`[FAIL-FAST] Avalon review has no ${role} seat`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Verdict, score and identities
// ─────────────────────────────────────────────────────────────────────────────

function accusation(reason: AvalonEndReason, accusedSeat: number, roles: RoleIndex): ReviewBlock {
  const person = (seat: number) => {
    const role = roleAt(seat, roles);
    return {
      seat,
      tone: sideTone(role),
      portrait: getRolePortrait(role),
      label: getAvalonRoleDisplayName(role),
    };
  };
  const target = person(accusedSeat);
  const isHit = reason === 'assassinationHit' || reason === 'earlyAssassinationHit';
  return {
    kind: 'encounter',
    source: person(seatOfRole('assassin', roles)),
    target,
    result: isHit ? '命中' : '未命中',
    tone: isHit ? 'evil' : 'good',
    caption: `刺客指认了${target.label}，${isHit ? '坏人获胜' : '梅林幸存'}。`,
  };
}

function heroBlock(viewModel: AvalonViewModel): ReviewBlock {
  const { winner, reason } = resolveEndedInstruction(viewModel);
  const copy = AVALON_END_REASON_COPY[reason];
  return {
    kind: 'hero',
    illustration: landscape,
    headline: [{ kind: 'text', text: copy.title }],
    tone: winner,
    stamps: [],
    byline: copy.description,
  };
}

function statsBlock(viewModel: AvalonViewModel): ReviewBlock {
  const settled = (result: AvalonQuestRecord['result']) =>
    viewModel.questResults.filter((candidate) => candidate === result).length;
  const vetoes = viewModel.roundHistory.reduce(
    (total, record) => total + record.proposals.filter((proposal) => !proposal.approved).length,
    0,
  );
  return {
    kind: 'stats',
    items: [
      {
        label: '任务成功',
        value: String(settled('success')),
        illustration: avalonVoteSuccessImage,
      },
      { label: '任务失败', value: String(settled('fail')), illustration: avalonVoteFailImage },
      { label: '提案否决', value: String(vetoes), illustration: ballot },
    ],
  };
}

/** Show the public avatar and the revealed role portrait separately. */
function rosterRow(
  seatView: AvalonSeatView,
  roles: RoleIndex,
  avatar: RoomRankingAvatar,
): ReviewRosterRow {
  const role = roleAt(seatView.seat, roles);
  const tone = sideTone(role);
  return {
    seat: seatView.seat,
    seatTone: tone,
    avatar,
    name: seatView.displayName,
    role: getAvalonRoleDisplayName(role),
    portrait: getRolePortrait(role),
    status: getAvalonFactionDisplayName(role),
    statusTone: tone,
    isOut: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Configuration and the lady of the lake
// ─────────────────────────────────────────────────────────────────────────────

function configFacts(viewModel: AvalonViewModel, hasLady: boolean): readonly ReviewFact[] {
  const { playerCount } = viewModel;
  if (!isAvalonPlayerCount(playerCount)) {
    throw new Error(`[FAIL-FAST] Avalon review has no board for ${playerCount} players`);
  }
  const plan = avalonQuestPlan(playerCount);
  return [
    {
      label: formatAvalonVoteMode(viewModel.voteMode),
      illustration: ballot,
      value: '最多组队',
      counters: [String(viewModel.vetoLimit)],
      suffix: '次',
    },
    { label: '任务人数', value: '', counters: plan.rounds.map(({ size }) => String(size)) },
    { label: '任务失败', value: plan.threshold },
    { label: '湖仙', value: hasLady ? '启用' : '不启用' },
  ];
}

/**
 * One step per lady round: the completed check with its result — every
 * identity is public in the review — or why it never happened.
 */
function ladySteps(
  viewModel: AvalonViewModel,
  roles: RoleIndex,
  avatarForSeat: (seat: number) => RoomRankingAvatar,
): readonly ReviewTimelineStep[] {
  return AVALON_LADY_ROUNDS.map((round): ReviewTimelineStep => {
    const title = `${formatAvalonQuestLabel(round)}后`;
    const check = viewModel.ladyHistory.find((record) => record.afterRound === round);
    if (check === undefined) {
      const record = viewModel.roundHistory.find((candidate) => candidate.round === round);
      return { title, tone: 'muted', lines: [[plain(formatAvalonLadySkipped(record))]] };
    }
    const targetRole = roleAt(check.targetSeat, roles);
    const tone = sideTone(targetRole);
    return {
      title,
      tone,
      lines: [],
      transfer: avalonLadyTransfer(
        check,
        viewModel.seats,
        avatarForSeat,
        getAvalonFactionDisplayName(targetRole),
      ),
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Quest process
// ─────────────────────────────────────────────────────────────────────────────

/** A started quest: how it closed as rail, tag and footnote; its proposals as rows. */
function questGroup(
  record: AvalonRoundRecordView,
  roles: RoleIndex,
  avatarForSeat: (seat: number) => RoomRankingAvatar,
): ReviewGroup {
  const title = formatAvalonQuestLabel(record.round);
  const rows = record.proposals.map((proposal) => {
    const decision = avalonDecision(proposal, (seat) => ({
      seat,
      tone: sideTone(roleAt(seat, roles)),
    }));
    return {
      ballots: avalonPublicBallots(proposal, avatarForSeat),
      decision: {
        ...decision,
        result: { ...decision.result, text: `提案${decision.result.text}` },
      },
    };
  });
  const { quest } = record;
  if (quest !== null) {
    const isSuccess = quest.result === 'success';
    return {
      title,
      railTone: isSuccess ? 'good' : 'evil',
      tag: {
        text: `任务${AVALON_QUEST_RESULT_LABELS[quest.result]}`,
        tone: isSuccess ? 'good' : 'evil',
      },
      rows,
      cards: {
        label: '匿名任务牌',
        images: [
          ...Array.from({ length: quest.successCount }, () => avalonVoteSuccessImage),
          ...Array.from({ length: quest.failCount }, () => avalonVoteFailImage),
        ],
      },
      footnote: `${quest.successCount} 成功 · ${quest.failCount} 失败`,
    };
  }
  if (record.vetoEnded) {
    return {
      title,
      railTone: 'evil',
      tag: { text: AVALON_VETO_ENDED_LABEL, tone: 'evil' },
      rows,
      footnote: formatAvalonVetoEndedNote(record.proposals.length),
    };
  }
  return {
    title,
    railTone: 'muted',
    tag: { text: AVALON_INTERRUPTED_LABEL, tone: 'muted' },
    rows,
    footnote: AVALON_INTERRUPTED_NOTE,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Document
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The review of an ended game. `gameSequence` is already the 1-based game
 * number: the engine counts it up at every deal.
 */
export function toAvalonReviewDocument(input: {
  readonly viewModel: AvalonViewModel;
  readonly avatarForSeat: (seat: number) => RoomRankingAvatar;
  readonly roomCode: string;
  readonly gameSequence: number;
}): RoomReviewDocument {
  const { viewModel, roomCode, gameSequence } = input;
  const roles = revealedRoles(viewModel.seats);
  const hasLady = viewModel.playerCount >= AVALON_LADY_MIN_PLAYERS;
  const { accusedSeat, reason } = resolveEndedInstruction(viewModel);
  const sections = createAvalonBoardInfoSections(viewModel.playerCount);
  if (!sections) throw new Error('[FAIL-FAST] Missing Avalon starting lineup');
  const blocks: ReviewBlock[] = [
    { kind: 'section', title: CONFIG_TITLE, illustration: book },
    reviewConfiguration(sections, getRolePortrait, []),
    { kind: 'facts', items: configFacts(viewModel, hasLady) },
    heroBlock(viewModel),
    statsBlock(viewModel),
  ];
  if (accusedSeat !== null) {
    blocks.push(
      { kind: 'section', title: '刺杀结局', illustration: shield },
      accusation(reason, accusedSeat, roles),
    );
  }
  if (hasLady) {
    blocks.push(
      { kind: 'section', title: LADY_TITLE, illustration: eye },
      { kind: 'timeline', steps: ladySteps(viewModel, roles, input.avatarForSeat) },
    );
  }
  // An assassin who strikes before the first vote settles leaves no quest to show.
  if (viewModel.roundHistory.length > 0) {
    blocks.push(
      { kind: 'section', title: QUESTS_TITLE, illustration: shield },
      { kind: 'trail', items: avalonRecordTrail(viewModel) },
      {
        kind: 'groups',
        groups: viewModel.roundHistory.map((record) =>
          questGroup(record, roles, input.avatarForSeat),
        ),
      },
    );
  }
  blocks.push(
    { kind: 'section', title: IDENTITIES_TITLE, illustration: eye },
    {
      kind: 'roster',
      columns: 1,
      rows: viewModel.seats.map((seat) => rosterRow(seat, roles, input.avatarForSeat(seat.seat))),
    },
  );
  return {
    presentation: 'journal',
    roundKey: `game-${gameSequence}`,
    kicker: `阿瓦隆 · 第 ${gameSequence} 局`,
    fileStem: `avalon-${roomCode}-${gameSequence}`,
    pages: [{ key: 'ended', label: null, blocks }],
  };
}
