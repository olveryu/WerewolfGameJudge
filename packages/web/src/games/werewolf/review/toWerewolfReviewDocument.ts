/**
 * The werewolf review document: the first night's report, the sheriff
 * election record when one was held, and the identity wall.
 *
 * Every sentence of the night comes from the engine's night review
 * (`getWerewolfNightReview`); this module only lays the sentences out and
 * gives them semantic tones: the actor's seat and role in the body tone,
 * what they did in the actor's faction tone, a dead seat number in that
 * player's faction tone.
 */

import type {
  DeathReason,
  GameState,
  NightReviewDeath,
  NightReviewIdentityEntry,
  NightReviewSheriffSection,
  RoleId,
  WerewolfNightReview,
} from '@game-judge/game-engine/games/werewolf/public';
import {
  Faction,
  findMatchingPresetName,
  getRoleCard,
  getRoleDisplayName,
} from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import forest from '@/assets/game-art/werewolf.webp';
import sheriffBadge from '@/assets/journal/sheriff.svg';
import sunset from '@/assets/journal/sunset.webp';
import { rosterSeatPlayer } from '@/features/room/model/createRoomSeatDataSource';
import { rankingAvatarForPlayer } from '@/features/room/model/rankingAvatar';
import { reviewConfiguration } from '@/features/room/review/reviewConfiguration';
import type {
  ReviewBlock,
  ReviewInline,
  ReviewRosterRow,
  ReviewStamp,
  ReviewTimelineStep,
  ReviewTone,
  RoomReviewDocument,
} from '@/features/room/review/types';
import { createSheriffElectionPresentationFromSection } from '@/games/werewolf/room/day/sheriffElectionPresentation';
import { DEATH_REASON_LABELS } from '@/games/werewolf/room/NightReview.helpers';

import { getRolePortrait } from '../assets/roleAvatars';
import { createWerewolfBoardInfoSections } from '../boardRoles';
import { nightStepArt } from '../nightStepArt';
import { getWerewolfPublicSettings } from '../rules';

const KICKER = '第一夜 · 夜报';
const TIMELINE_TITLE = '第一夜';
const SHERIFF_TITLE = '警长竞选';
const IDENTITIES_TITLE = '全员身份';
const PEACEFUL_HEADLINE = '昨夜平安夜';
const DEATH_CAUSE_SUFFIX = '出局';

type TextInline = Extract<ReviewInline, { readonly kind: 'text' }>;

function plain(text: string): TextInline {
  return { kind: 'text', text, tone: 'neutral' };
}

function toned(text: string, tone: ReviewTone): TextInline {
  return { kind: 'text', text, tone };
}

function seatInline(seat: number, tone: ReviewTone): ReviewInline {
  return { kind: 'seat', seat, tone };
}

function tagInline(text: string, tone: ReviewTone): ReviewInline {
  return { kind: 'tag', text, tone };
}

/** The one faction-tone rule: a role's faction names its tone in running text. */
function factionTone(roleId: RoleId): ReviewTone {
  switch (getRoleCard(roleId).faction) {
    case Faction.Wolf:
      return 'evil';
    case Faction.God:
      return 'special';
    case Faction.Villager:
      return 'good';
    case Faction.Special:
      return 'highlight';
  }
}

/** A seat medal's tone: the three main factions; third parties and unknowns stay neutral. */
function medalTone(roleId: RoleId | null): ReviewTone {
  if (roleId === null) return 'neutral';
  const tone = factionTone(roleId);
  return tone === 'highlight' ? 'neutral' : tone;
}

function identityRoleText(entry: NightReviewIdentityEntry): string {
  if (entry.isEmptySeat) return '空座';
  return entry.roleId === null ? '未分配' : getRoleDisplayName(entry.roleId);
}

/** 狼杀出局 for a recorded reason, the bare 出局 for a death with none. */
function deathCause(reason: DeathReason | null): string {
  return reason === null
    ? DEATH_CAUSE_SUFFIX
    : `${DEATH_REASON_LABELS[reason]}${DEATH_CAUSE_SUFFIX}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Night timeline sentences
// ─────────────────────────────────────────────────────────────────────────────

type IdentityIndex = ReadonlyMap<number, NightReviewIdentityEntry>;

function identityForSeat(seat: number, identities: IdentityIndex): NightReviewIdentityEntry {
  const identity = identities.get(seat);
  if (identity === undefined) {
    throw new Error(`[FAIL-FAST] Night review names seat ${seat} with no identity entry`);
  }
  return identity;
}

function bottomCardsSentence(roleIds: readonly RoleId[]): readonly TextInline[] {
  return [
    plain('底牌：'),
    ...roleIds.flatMap((roleId, index) => [
      ...(index > 0 ? [plain('、')] : []),
      toned(getRoleDisplayName(roleId), factionTone(roleId)),
    ]),
    plain('。'),
  ];
}

function deathsSentence(
  deaths: readonly NightReviewDeath[],
  identities: IdentityIndex,
): readonly TextInline[] {
  if (deaths.length === 0) return [plain('本夜无人出局。')];
  const inlines: TextInline[] = [];
  deaths.forEach((death, index) => {
    if (index > 0) inlines.push(plain(index === deaths.length - 1 ? '和' : '、'));
    const { roleId } = identityForSeat(death.seat, identities);
    inlines.push(
      roleId === null
        ? plain(formatSeat(death.seat))
        : toned(formatSeat(death.seat), factionTone(roleId)),
    );
  });
  inlines.push(plain('出局。'));
  return inlines;
}

/** The night as sentences: bottom cards, every engine line in order, then who is out. */
function nightSteps(
  review: WerewolfNightReview,
  identities: IdentityIndex,
): readonly ReviewTimelineStep[] {
  const sentence = (
    line: readonly TextInline[],
    drawing: ReviewTimelineStep['drawing'],
  ): ReviewTimelineStep => ({ title: null, tone: 'neutral', drawing, lines: [line] });
  return [
    ...(review.bottomCards.length === 0
      ? []
      : [sentence(bottomCardsSentence(review.bottomCards), 'cards')]),
    ...review.lines.map((line): ReviewTimelineStep => {
      const drawing = line.stepId === null ? 'moon' : nightStepArt(line.stepId).drawing;
      if (line.kind === 'explanation') {
        if (line.summary !== null) {
          return {
            ...sentence([plain(line.summary.phrase)], drawing),
            title: line.summary.subject,
            ...(line.attack && {
              action: {
                actor: [plain(line.summary.subject)],
                outcome: [
                  ...line.attack.voters.map((seat) => seatInline(seat, 'neutral')),
                  plain('袭击'),
                  seatInline(line.attack.target, 'out'),
                ],
              },
            }),
          };
        }
        return sentence([plain(`${line.text}。`)], drawing);
      }
      return {
        ...sentence(
          [
            toned(line.phrase, factionTone(line.roleId)),
            ...(line.result === null ? [] : [plain(line.result)]),
          ],
          drawing,
        ),
        title: `${formatSeat(line.seat)}${line.subject}`,
        action: {
          actor: [seatInline(line.seat, 'neutral'), plain(line.subject)],
          outcome: line.selection
            ? [
                plain(line.selection.verb),
                ...line.selection.seats.map((seat) => seatInline(seat, 'neutral')),
                ...(line.selection.faction
                  ? [
                      line.selection.faction === 'wolf'
                        ? tagInline('狼人', 'evil')
                        : tagInline('好人', 'good'),
                    ]
                  : []),
              ]
            : [
                plain(line.phrase),
                ...(line.result === null ? [] : [tagInline(line.result, 'neutral')]),
              ],
        },
      };
    }),
    {
      ...sentence(deathsSentence(review.deaths, identities), 'seal'),
      title: '天亮',
      ...(review.deaths.length > 0 && {
        action: {
          actor: [plain('天亮')],
          outcome: [...review.deaths.map(({ seat }) => seatInline(seat, 'out')), plain('出局')],
        },
      }),
      illustration: sunset,
    },
  ];
}

/**
 * The public election record as timeline steps. Registration is
 * status-only. Live submission progress belongs to the board, never the report.
 *
 * The engine decides the outcome. For a tied runoff combine the phase
 * note and result, summarising only the already public rounds.
 */
function sheriffSteps(section: NightReviewSheriffSection): readonly ReviewTimelineStep[] {
  const { rows } = createSheriffElectionPresentationFromSection(section);
  const tiedRunoff =
    section.kind === 'completed' &&
    section.result.kind === 'noSheriff' &&
    section.result.reason === 'runoffTie';
  return rows.flatMap((row): readonly ReviewTimelineStep[] => {
    switch (row.kind) {
      case 'phase':
        if (tiedRunoff) {
          const scores = rows
            .filter((item) => item.kind === 'round')
            .map((round) => {
              const label = round.key === 'first' ? '首轮' : '平票投票';
              return `${label} ${round.candidates.map(({ votes }) => votes).join(' : ')}`;
            });
          return [
            {
              title: '两轮平票 · 无警长',
              tone: 'muted',
              illustration: sheriffBadge,
              lines: [[plain(scores.join('　／　'))]],
              note: row.description,
            },
          ];
        }
        return [{ title: row.title, tone: 'neutral', lines: [[plain(row.description)]] }];
      case 'result': {
        if (tiedRunoff) return [];
        if (row.resultKind === 'elected') {
          if (row.sheriffSeat === null || row.bannerSubtitle === null) {
            throw new Error(
              '[FAIL-FAST] Sheriff election presentation has an elected result without a sheriff or an elected line',
            );
          }
          return [
            {
              title: row.timelineTitle,
              tone: 'highlight',
              lines: [[seatInline(row.sheriffSeat, 'highlight'), plain(row.bannerSubtitle)]],
            },
          ];
        }
        if (row.noSheriffText === null) {
          throw new Error(
            '[FAIL-FAST] Sheriff election presentation has a no-sheriff result without a reason',
          );
        }
        return [{ title: row.timelineTitle, tone: 'muted', lines: [[plain(row.noSheriffText)]] }];
      }
      case 'registration': {
        const lines: (readonly ReviewInline[])[] = [
          row.seats.length === 0
            ? [plain('无')]
            : row.seats.map(({ seat, isWithdrawn }) =>
                seatInline(seat, isWithdrawn ? 'muted' : 'neutral'),
              ),
        ];
        if (row.withdrawnNote !== null) lines.push([plain(row.withdrawnNote)]);
        return [{ title: '上警', drawing: 'speech', tone: 'neutral', lines }];
      }
      case 'candidates':
        return [
          {
            title: row.label,
            tone: 'neutral',
            lines: [row.seats.map((seat) => seatInline(seat, 'neutral'))],
          },
        ];
      case 'speaking':
        return [
          { title: '发言顺序', drawing: 'speech', tone: 'neutral', lines: [[plain(row.text)]] },
        ];
      case 'round': {
        const lines: (readonly ReviewInline[])[] = row.candidates.map((candidate) => [
          seatInline(candidate.seat, candidate.isWinner ? 'highlight' : 'neutral'),
          plain(`${candidate.votes} 票${candidate.voterSeats.length > 0 ? '：' : ''}`),
          ...candidate.voterSeats.map((seat) => seatInline(seat, 'neutral')),
          ...(candidate.isWinner ? [tagInline('当选', 'highlight')] : []),
        ]);
        if (row.abstainingSeats.length > 0) {
          lines.push([
            plain('弃票：'),
            ...row.abstainingSeats.map((seat) => seatInline(seat, 'muted')),
          ]);
        }
        if (row.isEmpty) lines.push([plain('无投票人')]);
        return [
          {
            title: row.title,
            drawing: 'ballot',
            tone: 'neutral',
            lines,
            counts: row.candidates.map((candidate) => candidate.votes),
          },
        ];
      }
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Document
// ─────────────────────────────────────────────────────────────────────────────

function heroBlock(review: WerewolfNightReview, identities: IdentityIndex): ReviewBlock {
  if (review.deaths.length === 0) {
    return {
      kind: 'hero',
      illustration: forest,
      headline: [{ kind: 'text', text: PEACEFUL_HEADLINE }],
      tone: 'neutral',
      stamps: [],
      byline: null,
    };
  }
  const stamps: ReviewStamp[] = review.deaths.map((death) => {
    const { note } = death;
    return {
      seat: death.seat,
      tone: 'out',
      title: identityRoleText(identityForSeat(death.seat, identities)),
      caption: deathCause(death.reason),
      note:
        note === null
          ? null
          : note.kind === 'wolfVotes'
            ? `狼队 ${note.votes} 票锁定`
            : `${getRoleDisplayName(note.actorRoleId)}下毒`,
    };
  });
  return {
    kind: 'hero',
    illustration: forest,
    headline: [
      { kind: 'text', text: '昨夜 ' },
      { kind: 'figure', text: String(review.deaths.length), tone: 'out' },
      { kind: 'text', text: ' 人出局' },
    ],
    tone: 'neutral',
    stamps,
    byline: null,
  };
}

function rosterRows(
  review: WerewolfNightReview,
  roster: GameState['roster'],
): readonly ReviewRosterRow[] {
  return review.identities.map((entry) => {
    const isOut = !entry.isAlive;
    const death = review.deaths.find(({ seat }) => seat === entry.seat);
    if (isOut !== (death !== undefined)) {
      throw new Error(`[FAIL-FAST] Night report death mismatch for seat ${entry.seat}`);
    }
    const occupant = roster[entry.seat];
    const player = !entry.isEmptySeat && occupant ? rosterSeatPlayer(occupant, entry.seat) : null;
    return {
      seat: entry.seat,
      seatTone: isOut ? 'out' : medalTone(entry.roleId),
      name: player?.displayName ?? null,
      ...(player && { avatar: rankingAvatarForPlayer(player) }),
      ...(entry.roleId === null ? {} : { portrait: getRolePortrait(entry.roleId) }),
      role: identityRoleText(entry),
      status: death ? deathCause(death.reason) : entry.isEmptySeat ? '' : '存活',
      statusTone: isOut ? 'out' : 'muted',
      isOut,
    };
  });
}

export function toWerewolfReviewDocument(input: {
  readonly state: Pick<GameState, 'roster' | 'templateRoles' | 'rules'>;
  readonly review: WerewolfNightReview;
  readonly roomCode: string;
  readonly gameSequence: GameState['gameSequence'];
}): RoomReviewDocument {
  const { review, roomCode, gameSequence, state } = input;
  const section = (title: string, ordinal: string): ReviewBlock => ({
    kind: 'section',
    title,
    ordinal,
  });
  const identities: IdentityIndex = new Map(review.identities.map((entry) => [entry.seat, entry]));
  const blocks: ReviewBlock[] = [
    section('本局配置', '壹'),
    {
      kind: 'section',
      title: `${findMatchingPresetName(state.templateRoles) ?? '自定义板子'} · ${review.identities.length} 人`,
    },
    reviewConfiguration(
      createWerewolfBoardInfoSections(state.templateRoles),
      getRolePortrait,
      getWerewolfPublicSettings(state),
    ),
    section(TIMELINE_TITLE, '贰'),
    heroBlock(review, identities),
    {
      kind: 'timeline',
      steps: nightSteps(review, identities),
    },
  ];
  if (review.sheriff !== undefined) {
    blocks.push(section(SHERIFF_TITLE, '叁'), {
      kind: 'timeline',
      steps: sheriffSteps(review.sheriff),
    });
  }
  blocks.push({ kind: 'divider' }, section(IDENTITIES_TITLE, review.sheriff ? '肆' : '叁'), {
    kind: 'roster',
    columns: 1,
    rows: rosterRows(review, state.roster),
  });
  return {
    presentation: 'journal',
    roundKey: `game-${gameSequence}`,
    kicker: KICKER,
    nightReport: {
      room: `房间 ${roomCode}\u3000/\u3000第 ${gameSequence + 1} 局`,
      table: `狼人杀 · ${review.identities.length} 人`,
    },
    fileStem: `werewolf-${roomCode}-${gameSequence + 1}`,
    pages: [{ key: 'night-1', label: null, blocks }],
  };
}
