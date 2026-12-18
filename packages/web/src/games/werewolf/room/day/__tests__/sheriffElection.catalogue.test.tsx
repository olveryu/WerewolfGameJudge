/**
 * The sheriff election as every viewer sees it, written out as a text file a person can read
 * and confirm. Elections are played through engine commands from a finished night; at every
 * moment the real status bar, hand, host cards and details panel are rendered for every seat
 * and for a spectator. A changed sentence is a diff of that file.
 */

import fs from 'node:fs';
import path from 'node:path';

import type {
  GameState,
  RoleId,
  SheriffElectionState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { getWerewolfNightReview } from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { act, render, renderHook } from '@testing-library/react';
import ts from 'typescript';

import { StageSettleCountdownAt } from '@/features/room/components/StageSettleCountdown';
import { useRoomActionZone } from '@/features/room/hooks/useRoomActionZone';
import type { RoomAction, RoomPlayerAction } from '@/features/room/model/RoomAction';
import {
  buildRoomActionZone,
  listRoomZoneKeyIds,
  type RoomActionZoneInput,
  type RoomActionZoneModel,
  type RoomZoneKey,
} from '@/features/room/model/RoomActionZone';
import {
  buildViewIdentityButton,
  VIEW_IDENTITY_LABEL,
} from '@/features/room/model/RoomPlayerActions';
import { toWerewolfReviewDocument } from '@/games/werewolf/review/toWerewolfReviewDocument';
import { SheriffElectionPanel } from '@/games/werewolf/room/components/SheriffElectionPanel';
import { SheriffVoteDialog } from '@/games/werewolf/room/components/SheriffVoteDialog';
import {
  createSheriffAdvanceAction,
  createSheriffSelfDestructAction,
} from '@/games/werewolf/room/createWerewolfHostManagement';
import { buildSheriffElectionBoardStatus } from '@/games/werewolf/room/day/sheriffElectionBoardStatus';
import { createSheriffElectionPlayerActions } from '@/games/werewolf/room/day/sheriffElectionPlayerActions';
import {
  type SheriffElectionPanelModel,
  useSheriffElection,
} from '@/games/werewolf/room/day/useSheriffElection';
import { BoardStatusPreview } from '@/test-utils/boardStatus';
import { keyGroupWrapper, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';

import { verifyCatalogue } from '../../../../../../../../scripts/lib/catalogues/verify.mjs';
import type { EngineGame } from '../../__tests__/harness/engineGame';
import { playBoardNightGame } from '../../__tests__/harness/engineNight';

type Phase = SheriffElectionState['phase'];

const PHASES: readonly Phase[] = [
  'registration',
  'candidateSpeech',
  'firstVote',
  'runoffSpeech',
  'runoffVote',
  'result',
  'completed',
];
const ROLES: readonly RoleId[] = [
  'villager',
  'villager',
  'villager',
  'seer',
  'witch',
  'wolf',
  'wolf',
];
const HOST_SEAT = 0;
const RULE = '='.repeat(72);
const SEPARATOR = ' ｜ ';
const REVIEW_SECTION_TITLE = '警长竞选';
/**
 * The room's own identity action, built as the room builds it. By day every seat has viewed its
 * identity, so the action is no longer pending: a row of the menu, not a key of the action zone.
 */
const IDENTITY_CARD: RoomPlayerAction = buildViewIdentityButton(
  { label: VIEW_IDENTITY_LABEL, onPress: () => undefined },
  {
    key: 'viewRole',
    audience: 'participant',
    standing: 'available',
    cellLabel: VIEW_IDENTITY_LABEL,
    cellDetail: null,
  },
);

// ---------------------------------------------------------------------------
// Playing an election
// ---------------------------------------------------------------------------

interface Move {
  /** What happened, as the list names the moment. */
  readonly title: string;
  readonly act: (game: EngineGame) => void;
}

const asSeat = (seat: number, command: WerewolfPublicCommand, title: string): Move => ({
  title,
  act: (game) => game.dispatchAsSeatOrThrow(seat, command, title),
});
const register = (seat: number): Move =>
  asSeat(seat, { type: 'werewolf.sheriff.register' }, `${formatSeat(seat)}报名`);
const cancelRegistration = (seat: number): Move =>
  asSeat(seat, { type: 'werewolf.sheriff.cancelRegistration' }, `${formatSeat(seat)}撤回报名`);
const withdraw = (seat: number): Move =>
  asSeat(seat, { type: 'werewolf.sheriff.withdraw' }, `${formatSeat(seat)}退水`);
const vote = (seat: number, targetSeat: number | null): Move =>
  asSeat(
    seat,
    { type: 'werewolf.sheriff.vote', targetSeat },
    targetSeat === null
      ? `${formatSeat(seat)}弃票`
      : `${formatSeat(seat)}投${formatSeat(targetSeat)}`,
  );
const advance = (title: string): Move => ({
  title,
  act: (game) => game.dispatchAsHostOrThrow({ type: 'werewolf.sheriff.advance' }, title),
});
const selfDestruct: Move = {
  title: '房主以自爆结束竞选',
  act: (game) =>
    game.dispatchAsHostOrThrow({ type: 'werewolf.sheriff.endBySelfDestruct' }, 'self-destruct'),
};
/** Let the armed countdown run out, as the server's timer does. */
const countdownEnds = (title: string): Move => ({
  title,
  act: (game) => {
    const deadline = deadlineOf(requireElection(game.getGameState()));
    if (deadline === undefined) throw new Error(`[TEST] ${title}: no countdown is armed`);
    game.dispatchSystemOrThrow({ type: 'werewolf.phase.settleExpired' }, title, {
      nowMs: deadline,
    });
  },
});

const TWO_CANDIDATES_TO_VOTE: readonly Move[] = [
  register(1),
  register(2),
  advance('房主结束报名'),
  advance('房主结束发言'),
];
const TIED_FIRST_VOTE: readonly Move[] = [
  ...TWO_CANDIDATES_TO_VOTE,
  vote(0, 1),
  vote(3, 1),
  vote(4, 2),
  vote(5, 2),
  vote(6, null),
  countdownEnds('首轮投票倒计时结束'),
  countdownEnds('首轮结果公布结束'),
];

const ELECTIONS: readonly { readonly name: string; readonly moves: readonly Move[] }[] = [
  { name: '无人报名', moves: [advance('房主结束报名')] },
  {
    name: '全员报名',
    moves: [...ROLES.keys()].map(register).concat(advance('房主结束报名'), advance('房主结束发言')),
  },
  {
    name: '只有一人报名',
    moves: [register(1), advance('房主结束报名'), advance('房主结束发言')],
  },
  {
    name: '报名后撤回，两人竞选，首轮选出',
    moves: [
      register(1),
      register(2),
      register(3),
      cancelRegistration(3),
      advance('房主结束报名'),
      advance('房主结束发言'),
      vote(0, 1),
      vote(3, 2),
      vote(3, 1),
      vote(4, 2),
      vote(5, null),
      vote(6, 1),
      countdownEnds('首轮投票倒计时结束'),
    ],
  },
  {
    name: '首轮平票，平票轮选出',
    moves: [
      ...TIED_FIRST_VOTE,
      advance('房主结束平票发言'),
      vote(0, 1),
      vote(3, 1),
      vote(4, 1),
      vote(5, 2),
      vote(6, null),
      countdownEnds('平票投票倒计时结束'),
    ],
  },
  {
    name: '平票轮仍然平票',
    moves: [
      ...TIED_FIRST_VOTE,
      advance('房主结束平票发言'),
      vote(0, 1),
      vote(3, 1),
      vote(4, 2),
      vote(5, 2),
      vote(6, null),
      countdownEnds('平票投票倒计时结束'),
    ],
  },
  {
    name: '平票发言时一人退水',
    moves: [...TIED_FIRST_VOTE, withdraw(2), advance('房主结束平票发言')],
  },
  {
    name: '首轮无人得票',
    moves: [
      ...TWO_CANDIDATES_TO_VOTE,
      vote(0, null),
      vote(3, null),
      vote(4, null),
      vote(5, null),
      vote(6, null),
      countdownEnds('首轮投票倒计时结束'),
    ],
  },
  {
    name: '发言时退水，只剩一人',
    moves: [
      register(1),
      register(2),
      register(3),
      advance('房主结束报名'),
      withdraw(3),
      withdraw(2),
      advance('房主结束发言'),
    ],
  },
  {
    name: '发言时全部退水',
    moves: [
      register(1),
      register(2),
      advance('房主结束报名'),
      withdraw(1),
      withdraw(2),
      advance('房主结束发言'),
    ],
  },
  {
    name: '发言时自爆',
    moves: [register(1), register(2), advance('房主结束报名'), selfDestruct],
  },
  { name: '投票时自爆', moves: [...TWO_CANDIDATES_TO_VOTE, vote(0, 1), selfDestruct] },
];

function requireElection(state: GameState): SheriffElectionState {
  // The record stays on the state after the election closes and the game ends.
  if (state.sheriffElection === undefined) throw new Error('[TEST] There is no sheriff election');
  return state.sheriffElection;
}

/** The armed countdown of a voting or result phase, if any. */
function deadlineOf(election: SheriffElectionState): number | undefined {
  return 'deadline' in election ? election.deadline : undefined;
}

function finishNarration(game: EngineGame): void {
  while (game.getGameState().isAudioPlaying) game.acknowledgePendingAudioOrThrow('narration');
}

// ---------------------------------------------------------------------------
// Recording what a viewer sees
// ---------------------------------------------------------------------------

/**
 * The element a text node reads as part of: its parent, or for a term kept whole by
 * `WholeTermsText` (a span inside the sentence) the sentence around it.
 */
function isWholeTerm(node: Node): boolean {
  return node.parentElement?.classList.contains('whole-term') === true;
}

function proseOf(node: Node): Element | null {
  return isWholeTerm(node) ? (node.parentElement?.parentElement ?? null) : node.parentElement;
}

function textOf(container: HTMLElement): string {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const parts: { prose: Element | null; endsInTerm: boolean; text: string }[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const prose = proseOf(node);
    const term = isWholeTerm(node);
    const text = node.textContent ?? '';
    const last = parts.at(-1);
    // A term kept whole reads as part of its sentence: joined to the text either side of it.
    if (last !== undefined && last.prose === prose && (term || last.endsInTerm)) {
      last.text += text;
      last.endsInTerm = term;
    } else {
      parts.push({ prose, endsInTerm: term, text });
    }
  }
  return parts
    .map(({ text }) => text.trim())
    .filter((text) => text !== '')
    .join(SEPARATOR);
}

function renderedText(element: React.ReactElement): string {
  const view = render(element, { wrapper: keyGroupWrapper() });
  try {
    return textOf(view.container);
  } finally {
    view.unmount();
  }
}

/** A dialog renders into a portal: read the whole document while it is open. */
function renderedDialogText(element: React.ReactElement): string {
  // An idle room's key group, as RoomShell provides it to the dialogs it opens.
  const view = render(element, { wrapper: keyGroupWrapper() });
  try {
    return textOf(view.baseElement);
  } finally {
    view.unmount();
  }
}

/** Press a key of the action zone and describe what the zone asks in place. */
function pressOf(key: RoomZoneKey): string {
  const zone: RoomActionZoneModel = {
    kind: 'choices',
    seatHint: null,
    sections: [
      {
        owner: 'player',
        title: null,
        portrait: null,
        message: null,
        note: null,
        settleCountdown: null,
        keys: [key],
      },
    ],
    lookups: [],
  };
  const hook = renderHook(() => useRoomActionZone(zone, testKeyGroup()));
  try {
    act(() => hook.result.current.pressKey(key));
    const shown = hook.result.current.zone;
    if (shown.kind !== 'interaction' || shown.interaction.kind !== 'confirm') return '（直接执行）';
    const { title, body, confirmLabel } = shown.interaction;
    return `确认「${title}」${body ?? ''} 键：取消／${confirmLabel}`;
  } finally {
    hook.unmount();
  }
}

function describeKey(key: RoomZoneKey): string {
  if (roomKeyState(key).kind !== 'ready') return `${key.label}（不可用）`;
  if (!key.opensDialog) return `${key.label} → ${pressOf(key)}`;
  return `${key.label} → ${key.id === 'player:sheriff-open-vote' ? '打开投票弹窗' : '打开详情面板'}`;
}

function hostKey(action: RoomAction | null): readonly RoomZoneKey[] {
  if (action === null) return [];
  return [
    {
      id: `host:${action.key}`,
      label: action.label,
      role: action.category === 'danger' ? 'danger-entry' : 'primary',
      press: action.press,
      opensDialog: action.opensDialog ?? false,
      confirmation: action.confirmation ?? null,
      testID: action.testID,
    },
  ];
}

interface Sighting {
  readonly phase: Phase;
  readonly phaseTitle: string;
  readonly moment: string;
  readonly who: string;
  readonly personal: readonly string[];
  readonly host: readonly string[];
  readonly panel: string;
  /** The description inside the result dialog; null outside the result phase. */
  readonly resultDialog: string | null;
  /** The election's record in the night report, the same for every viewer. */
  readonly review: readonly string[];
}

function describeViewer(election: SheriffElectionState, seat: number | null): string {
  if (seat === null) return '观战者';
  const standing = election.withdrawnSeats.includes(seat)
    ? '已退水'
    : election.registeredSeats.includes(seat)
      ? '上警'
      : '警下';
  return `${formatSeat(seat)}（${seat === HOST_SEAT ? '房主，' : ''}${standing}）`;
}

function observe(state: GameState, moment: string, seat: number | null): Sighting {
  const election = requireElection(state);
  const isHost = seat === HOST_SEAT;
  const deadline = deadlineOf(election);
  const hook = renderHook(() =>
    useSheriffElection({
      gameState: state,
      effectiveSeat: seat,
      isHost,
      deadlineAt: deadline ?? null,
      submit: () => Promise.resolve(true),
    }),
  );
  const model: SheriffElectionPanelModel | null = hook.result.current;
  if (model === null) throw new Error('[TEST] The election has no panel model');
  try {
    const dock = createSheriffElectionPlayerActions({
      election: model,
      roomTools: seat === null ? [] : [IDENTITY_CARD],
      isAudioPlaying: false,
      openDetails: () => undefined,
      openVote: vi.fn(),
    });
    const zoneInput: RoomActionZoneInput = {
      gameType: 'werewolf',
      phase: model.view.phase,
      stepId: null,
      isHidden: false,
      playerActions: dock,
      hostManagement: null,
      interaction: null,
      step: null,
      seatHint: null,
      roomLookups: [],
    };
    const zone = buildRoomActionZone(zoneInput);
    // The zone owns every lookup, shown or not yet settled; the menu lists only what it leaves.
    const zoneKeyIds = listRoomZoneKeyIds(zoneInput);
    const zoneKeys =
      zone.kind === 'choices' ? zone.sections.flatMap((section) => section.keys) : [];
    // The settle countdown stands right above the keys it settles, so it reads first.
    const countdowns =
      zone.kind === 'choices'
        ? zone.sections.flatMap((section) =>
            section.settleCountdown === null
              ? []
              : [
                  renderedText(
                    <StageSettleCountdownAt
                      countdown={section.settleCountdown}
                      testId="catalogue-settle-countdown"
                    />,
                  ),
                ],
          )
        : [];
    const keys = [...countdowns, ...zoneKeys.map(describeKey)];
    const lookups = zone.kind === 'absent' ? [] : zone.lookups.map((key) => key.label);
    const menu = dock.actions
      .filter((action) => !zoneKeyIds.has(`player:${action.key}`))
      .map((action) =>
        action.opensDialog === true ? `${action.label} → 打开详情面板` : action.label,
      );
    const host = isHost
      ? [
          ...hostKey(createSheriffAdvanceAction(model)),
          ...hostKey(createSheriffSelfDestructAction(model)),
        ].map(describeKey)
      : [];
    return {
      phase: model.view.phase,
      phaseTitle: model.view.phaseTitle,
      moment,
      who: describeViewer(election, seat),
      personal: [
        `顶部状态：${renderedText(
          <BoardStatusPreview status={buildSheriffElectionBoardStatus(model, isHost)} />,
        )}`,
        `底部状态栏：${dock.message ?? '（无）'}`,
        `行动区：${keys.length === 0 ? '（无）' : keys.join(SEPARATOR)}`,
        `查阅栏：${lookups.length === 0 ? '（无）' : lookups.join(SEPARATOR)}`,
        `菜单：${menu.length === 0 ? '（无）' : menu.join(SEPARATOR)}`,
        ...(model.view.canVote
          ? [
              `投票弹窗：${renderedDialogText(
                <SheriffVoteDialog model={model} onClose={() => undefined} />,
              )}`,
            ]
          : []),
      ],
      host,
      panel: renderedText(<SheriffElectionPanel model={model} />),
      resultDialog: model.view.phase === 'result' ? model.view.phaseDescription : null,
      review: describeReviewRecord(state),
    };
  } finally {
    hook.unmount();
  }
}

/** The election's part of the night report, built by the report's own pipeline. */
function describeReviewRecord(state: GameState): readonly string[] {
  const blocks = toWerewolfReviewDocument({
    review: getWerewolfNightReview(state),
    roomCode: state.roomCode,
    gameSequence: state.gameSequence,
  }).pages.flatMap((page) => page.blocks);
  const titleAt = blocks.findIndex(
    (block) => block.kind === 'section' && block.title === REVIEW_SECTION_TITLE,
  );
  const timeline = blocks[titleAt + 1];
  if (titleAt === -1 || timeline?.kind !== 'timeline') {
    throw new Error('[TEST] The night report has no sheriff election record');
  }
  return timeline.steps.flatMap((step) => {
    const lines = step.lines.map((line) =>
      line
        .map((inline) => {
          if (inline.kind === 'seat') return formatSeat(inline.seat);
          return inline.kind === 'tag' ? `[${inline.text}]` : inline.text;
        })
        .join(''),
    );
    return [step.title ?? '', ...lines.map((line) => `  ${line}`)].filter((line) => line !== '');
  });
}

function playElections(): Sighting[] {
  // The countdown sentences read the clock; hold it so the list is the same on every run.
  vi.useFakeTimers({ now: 0, toFake: ['Date'] });
  try {
    return ELECTIONS.flatMap(({ name, moves }) => {
      const game = playBoardNightGame(ROLES, {
        isQuiet: true,
        rules: { isSheriffElectionEnabled: true },
      });
      finishNarration(game);
      const sightings: Sighting[] = [];
      const record = (moment: string): void => {
        const state = game.getGameState();
        vi.setSystemTime((deadlineOf(requireElection(state)) ?? 0) - 3000);
        for (const seat of [...ROLES.keys(), null]) {
          sightings.push(observe(state, `${name} › ${moment}`, seat));
        }
      };
      record('竞选开始');
      const play = (move: Move): void => {
        move.act(game);
        finishNarration(game);
        record(move.title);
      };
      moves.forEach(play);
      // Every outcome is announced for a few seconds before the election closes.
      if (requireElection(game.getGameState()).phase === 'result') {
        play(countdownEnds('结果公布结束'));
      }
      if (requireElection(game.getGameState()).phase !== 'completed') {
        throw new Error(`[TEST] ${name}: the election did not finish`);
      }
      return sightings;
    });
  } finally {
    vi.useRealTimers();
  }
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

/** Seat numbers, counts, and how many seats a list names do not make a new situation. */
function normalize(text: string): string {
  return text
    .replace(/\d+/g, 'N')
    .replace(/N号(?:(?:、| ｜ | )?N号)*/g, 'N号…')
    .replace(/(^|(?<= ｜ ))N(?: ｜ N)*(?= ｜ |$)/gm, 'N…');
}

class Situations {
  private readonly entries = new Map<
    string,
    { readonly lines: readonly string[]; readonly example: string; readonly moments: Set<string> }
  >();

  add(lines: readonly string[], moment: string, who: string | null): void {
    const key = normalize(lines.join('\n'));
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      existing.moments.add(moment);
      return;
    }
    this.entries.set(key, {
      lines,
      example: who === null ? `「${moment}」` : `「${moment}」时的${who}`,
      moments: new Set([moment]),
    });
  }

  render(title: string): string[] {
    if (this.entries.size === 0) return [];
    return [
      `【${title}】${this.entries.size} 种`,
      ...[...this.entries.values()].flatMap((entry, index) => [
        `(${index + 1}) ${entry.moments.size} 个时刻出现，例如${entry.example}`,
        ...entry.lines.map((line) => `    ${line}`),
        '',
      ]),
    ];
  }
}

function renderCatalogue(sightings: readonly Sighting[]): string {
  const out: string[] = [
    '狼人杀警长竞选逐阶段清单',
    '',
    '本文件由测试生成（day/__tests__/sheriffElection.catalogue.test.tsx），不要手改。',
    '显示的文字变了，测试会失败；重新生成后，变化就是这份文件的差异。',
    '',
    `来源：${ELECTIONS.length} 场竞选。每一场都从一个打完的夜晚开始，通过正式命令一步步进行；`,
    '每个时刻都为每个座位和一名观战者渲染真实的界面，记下上面的文字。',
    '',
    '读法：',
    '- 「顶部状态」是座位盘上方那一栏，「底部状态栏」和「行动区」在屏幕下方；「菜单」是页眉「菜单」键里的入口。',
    '- 行动区的键后面的「确认」是按下这个键后在行动区里就地出现的确认。',
    '- 「详情面板」是点开竞选详情后看到的内容，各块文字用“｜”隔开。',
    '- 结果公布时弹出的窗口固定标题“警长竞选结果”和倒计时“N 秒后继续”写在房间页面里，',
    '  不在本清单内；它的说明文字和详情面板在。',
    '- 相同的显示只列一次：只有座位号和数字不同的，算同一种。',
    '- 只给读屏软件的说明（例如“投给3号”）和提交失败时的提示不在本清单内。',
    '',
  ];
  PHASES.forEach((phase, index) => {
    const inPhase = sightings.filter((sighting) => sighting.phase === phase);
    const personal = new Situations();
    const host = new Situations();
    const panel = new Situations();
    const resultDialog = new Situations();
    const review = new Situations();
    for (const sighting of inPhase) {
      if (sighting.resultDialog !== null) {
        resultDialog.add([sighting.resultDialog], sighting.moment, null);
      }
      review.add(sighting.review, sighting.moment, null);
      personal.add(sighting.personal, sighting.moment, sighting.who);
      if (sighting.host.length > 0) host.add(sighting.host, sighting.moment, null);
      panel.add([sighting.panel], sighting.moment, sighting.who);
    }
    out.push(
      RULE,
      `${index + 1}. ${inPhase[0]?.phaseTitle ?? '（没有任何一场竞选走到）'}（${phase}）`,
      RULE,
      '',
      ...personal.render('每个人自己看到的状态、行动区和菜单'),
      ...host.render('房主在行动区里的键'),
      ...resultDialog.render('结果弹窗里的说明（弹窗里同时显示详情面板）'),
      ...panel.render('详情面板'),
      ...review.render('复盘里的竞选记录'),
    );
  });
  return `${out.join('\n').trimEnd()}\n`;
}

// ---------------------------------------------------------------------------
// Sentences written for the election
// ---------------------------------------------------------------------------

const ROOM_DIRECTORY = path.resolve(__dirname, '../..');
const ELECTION_SOURCES = [
  'day/sheriffElectionPlayerActions.ts',
  'day/sheriffElectionPresentation.ts',
  'day/sheriffElectionViewModel.ts',
  'day/useSheriffElection.ts',
  'day/sheriffElectionBoardStatus.ts',
  'components/SheriffElectionPanel.tsx',
  'components/SheriffElectionReadOnly.tsx',
  'components/SheriffVoteDialog.tsx',
];

/** Written fragments the list cannot show, each with where they appear instead. */
const SHOWN_ELSEWHERE: Readonly<Record<string, string>> = {
  号弃票: 'screen-reader label of an abstaining seat',
  的投票人: "screen-reader label of a candidate's voters",
  警长候选人: 'screen-reader label of the ballot',
  投给: "screen-reader label of a candidate's square in the vote dialog",
  竞选投票: 'names the command in the failure message when a ballot cannot be sent',
  推进竞选: 'names the command in the failure message when the host cannot advance',
};

/** Every Chinese fragment written in a source file: literals, template pieces, and JSX text. */
function collectWrittenFragments(relativePath: string): string[] {
  const filePath = path.join(ROOM_DIRECTORY, relativePath);
  const source = ts.createSourceFile(
    filePath,
    fs.readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const fragments: string[] = [];
  const keep = (text: string): void => {
    const trimmed = text.trim();
    if (/\p{Script=Han}/u.test(trimmed)) fragments.push(trimmed);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) keep(node.text);
    if (ts.isTemplateExpression(node)) {
      keep(node.head.text);
      for (const span of node.templateSpans) keep(span.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return fragments;
}

const SIGHTINGS = playElections();

describe('sheriff election step-by-step list', () => {
  it('matches the generated list of what every viewer sees in every phase', () => {
    verifyCatalogue('werewolf-sheriff', renderCatalogue(SIGHTINGS));
  });

  it('reaches every phase of the election', () => {
    expect([...new Set(SIGHTINGS.map((sighting) => sighting.phase))].sort()).toEqual(
      [...PHASES].sort(),
    );
  });

  it('shows every sentence written for the election in some played election', () => {
    const shown = SIGHTINGS.flatMap((sighting) => [
      ...sighting.personal,
      ...sighting.host,
      sighting.panel,
      sighting.resultDialog ?? '',
      ...sighting.review,
    ]).join('\n');
    const unshown = [...new Set(ELECTION_SOURCES.flatMap(collectWrittenFragments))]
      .filter((fragment) => !shown.includes(fragment))
      .sort();

    // Exactly the listed exceptions: a new unshown sentence fails, and so does a stale exception.
    expect(unshown).toEqual(Object.keys(SHOWN_ELSEWHERE).sort());
  });
});
