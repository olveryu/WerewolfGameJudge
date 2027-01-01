/**
 * Cross-game review contract (docs/game-review-share-design.md §9.1).
 *
 * Every game type ships a review, and every review honours the platform's
 * rules on rounds played through the game's real engine: nothing to review
 * in the lobby; at the end, a document the platform accepts, named for its
 * game and room, that eligible readers may share — resolved purely to plain data
 * and keyed by its round, so a new round never reuses the last round's
 * export. The registry is exhaustive over `GameType` except the toolbox,
 * which has no ending and therefore never offers a review; the
 * new-game generator registers each new game's rounds (`<GAME>_REVIEW_ROUNDS`
 * in `packages/web/src/test-utils/<gameId>State.ts`).
 *
 * The source rules pin the boundary: only the platform's review module
 * renders, captures and shares a review, and an entry renders only through
 * `buildRequiredReviewButton` (over `buildReviewBottomButton`), the lookup bar's review cell.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import type { ToolboxView } from '@game-judge/game-engine/games/toolbox/public';
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { assertReviewDocument } from '@/features/room/review/assertReviewDocument';
import { serializeReviewDocument } from '@/features/room/review/serializeReviewDocument';
import type {
  RoomReviewAvailability,
  RoomReviewContribution,
  RoomReviewDocument,
} from '@/features/room/review/types';
import { avalonReview } from '@/games/avalon/review/avalonReview';
import { decryptoReview } from '@/games/decrypto/review/decryptoReview';
import { drawbluffReview } from '@/games/drawbluff/review/drawbluffReview';
import { drawGuessReview } from '@/games/drawguess/review/drawGuessReview';
import { fibReview } from '@/games/fibking/review/fibReview';
import { foreheadReview } from '@/games/forehead/review/foreheadReview';
import { pictionaryReview } from '@/games/pictionary/review/pictionaryReview';
import { secrethitlerReview } from '@/games/secrethitler/review/secrethitlerReview';
import { spotmatchReview } from '@/games/spotmatch/review/spotmatchReview';
import { storyRelayReview } from '@/games/storyrelay/review/storyRelayReview';
import { toolboxReview } from '@/games/toolbox/review/toolboxReview';
import { undercoverReview } from '@/games/undercover/review/undercoverReview';
import { werewolfReview } from '@/games/werewolf/review/werewolfReview';
import { AVALON_REVIEW_ROUNDS } from '@/test-utils/avalonState';
import { DECRYPTO_REVIEW_ROUNDS } from '@/test-utils/decryptoState';
import { DRAWBLUFF_REVIEW_ROUNDS } from '@/test-utils/drawbluffState';
import { DRAWGUESS_REVIEW_ROUNDS } from '@/test-utils/drawguessState';
import { FIBKING_REVIEW_ROUNDS } from '@/test-utils/fibkingState';
import { FOREHEAD_REVIEW_ROUNDS } from '@/test-utils/foreheadState';
import { PICTIONARY_REVIEW_ROUNDS } from '@/test-utils/pictionaryState';
import type { ReviewTestRounds } from '@/test-utils/reviewTestRounds';
import { viewerFor } from '@/test-utils/roomViewer';
import { SECRETHITLER_REVIEW_ROUNDS } from '@/test-utils/secrethitlerState';
import { SPOTMATCH_REVIEW_ROUNDS } from '@/test-utils/spotmatchState';
import { STORYRELAY_REVIEW_ROUNDS } from '@/test-utils/storyrelayState';
import { UNDERCOVER_REVIEW_ROUNDS } from '@/test-utils/undercoverState';
import { WEREWOLF_REVIEW_ROUNDS } from '@/test-utils/werewolfNightReview';

const ROOM_CODE = '1234';
const HOST = viewerFor('host');
const HOST_USER_ID = HOST.userId;
const TOOLBOX_ACTIVE_VIEW: ToolboxView = {
  gameType: 'toolbox',
  roomCode: '1234',
  hostUserId: HOST_USER_ID,
  viewerUserId: HOST_USER_ID,
  isViewerMember: true,
  memberCount: 2,
  roster: [
    { userId: HOST_USER_ID, isSeated: true, profile: { displayName: '房主' } },
    { userId: 'guest', isSeated: true, profile: { displayName: '玩家' } },
  ],
  config: {
    tools: ['identity'],
    identity: { identities: [{ name: '身份', description: '', count: 2 }], cardsPerPlayer: 1 },
  },
  configVersion: 1,
  dice: null,
  phase: {
    kind: 'active',
    sessionId: 'session',
    participantCount: 2,
    identity: {
      config: { identities: [{ name: '身份', description: '', count: 2 }], cardsPerPlayer: 1 },
      remainingTotal: 0,
    },
    participation: { kind: 'participant', hand: [0] },
  },
};

/** One game's review over its rounds, resolved for the host. */
interface ReviewContractCase {
  readonly resolveLobby: () => RoomReviewAvailability;
  /** One finished round resolved twice, then as the room's next round. */
  readonly resolveEnded: () => {
    readonly first: RoomReviewAvailability;
    readonly again: RoomReviewAvailability;
    readonly nextRound: RoomReviewAvailability;
  };
}

function reviewCase<TState>(
  contribution: RoomReviewContribution<TState>,
  rounds: ReviewTestRounds<TState>,
): ReviewContractCase {
  const resolve = (state: TState) =>
    contribution.resolve({ state, viewer: HOST, roomCode: ROOM_CODE });
  return {
    resolveLobby: () => resolve(rounds.lobby()),
    resolveEnded: () => {
      const ended = rounds.ended();
      return {
        first: resolve(ended),
        again: resolve(ended),
        nextRound: resolve(rounds.nextRound(ended)),
      };
    },
  };
}

const REVIEW_CONTRACT = {
  werewolf: reviewCase(werewolfReview, WEREWOLF_REVIEW_ROUNDS),
  undercover: reviewCase(undercoverReview, UNDERCOVER_REVIEW_ROUNDS),
  fibking: reviewCase(fibReview, FIBKING_REVIEW_ROUNDS),
  storyrelay: reviewCase(storyRelayReview, STORYRELAY_REVIEW_ROUNDS),
  pictionary: reviewCase(pictionaryReview, PICTIONARY_REVIEW_ROUNDS),
  drawguess: reviewCase(drawGuessReview, DRAWGUESS_REVIEW_ROUNDS),
  avalon: reviewCase(avalonReview, AVALON_REVIEW_ROUNDS),
  spotmatch: reviewCase(spotmatchReview, SPOTMATCH_REVIEW_ROUNDS),
  secrethitler: reviewCase(secrethitlerReview, SECRETHITLER_REVIEW_ROUNDS),
  decrypto: reviewCase(decryptoReview, DECRYPTO_REVIEW_ROUNDS),
  drawbluff: reviewCase(drawbluffReview, DRAWBLUFF_REVIEW_ROUNDS),
  forehead: reviewCase(foreheadReview, FOREHEAD_REVIEW_ROUNDS),
} as const satisfies Record<Exclude<GameType, 'toolbox'>, ReviewContractCase>;

function documentOf(availability: RoomReviewAvailability): RoomReviewDocument {
  if (availability.kind !== 'available') {
    throw new Error(`expected an available review, got ${availability.kind}`);
  }
  return availability.document;
}

function plainData(document: RoomReviewDocument): string {
  return canonicalJson(serializeReviewDocument(document));
}

describe.each(Object.entries(REVIEW_CONTRACT))('%s review', (gameType, contract) => {
  it('has nothing to review in the lobby', () => {
    expect(contract.resolveLobby()).toEqual({ kind: 'notEnded' });
  });

  it('lets the host read and share a finished round as a well-formed document', () => {
    const { first } = contract.resolveEnded();
    if (first.kind !== 'available') throw new Error(`expected an available review`);
    expect(first.sharing).toEqual({ isAllowed: true });
    expect(() => assertReviewDocument(first.document)).not.toThrow();
    expect(first.document.fileStem).toMatch(new RegExp(`^${gameType}-${ROOM_CODE}(-|$)`));
    expect(first.document.kicker).not.toBe('');
    expect(first.document.footer).not.toBe('');
    const blocks = first.document.pages.flatMap((page) => page.blocks);
    const lineup = blocks.filter((block) => block.kind === 'configuration');
    const hasRoles = ['werewolf', 'avalon', 'secrethitler', 'undercover', 'fibking'].includes(
      gameType,
    );
    expect(lineup).toHaveLength(hasRoles ? 1 : 0);
    if (hasRoles) {
      expect(blocks.slice(-3)).toMatchObject([
        { kind: 'configuration' },
        { kind: 'section', title: '全员身份' },
        { kind: 'roster' },
      ]);
      expect(lineup[0]?.sections.some(({ items }) => items.length > 0)).toBe(true);
      expect(lineup[0]).not.toHaveProperty('settings');
      expect(lineup[0]).not.toHaveProperty('portraits');
    } else {
      expect(blocks).not.toContainEqual(
        expect.objectContaining({ kind: 'section', title: '本局配置' }),
      );
    }
  });

  it('resolves the same round to the same plain data', () => {
    const { first, again } = contract.resolveEnded();
    expect(plainData(documentOf(again))).toBe(plainData(documentOf(first)));
  });

  it('keys the document by its round', () => {
    const { first, nextRound } = contract.resolveEnded();
    expect(documentOf(nextRound).roundKey).not.toBe(documentOf(first).roundKey);
  });
});

describe('toolbox review', () => {
  it('never offers a review because a toolbox session has no ending', () => {
    expect(
      toolboxReview.resolve({ state: TOOLBOX_ACTIVE_VIEW, viewer: HOST, roomCode: ROOM_CODE }),
    ).toEqual({ kind: 'notEnded' });
  });
});

const SRC_DIR = join(import.meta.dirname, '..');
const REVIEW_DIR = join(SRC_DIR, 'features/room/review');

const TEST_SUPPORT_DIRS = new Set(['__tests__', '__mocks__', 'test-utils']);

function productionFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      return TEST_SUPPORT_DIRS.has(entry) ? [] : productionFiles(fullPath);
    }
    return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [fullPath] : [];
  });
}

/** Production files outside the review module whose source matches `pattern`. */
function violationsOutsideReview(pattern: RegExp): string[] {
  return productionFiles(SRC_DIR)
    .filter((file) => !file.startsWith(REVIEW_DIR))
    .filter((file) => pattern.test(readFileSync(file, 'utf-8')))
    .map((file) => relative(SRC_DIR, file));
}

describe('review boundary', () => {
  it('renders, captures and exports a review only inside the review module', () => {
    expect(
      violationsOutsideReview(/['"][^'"]*\breview\/(?:components\/|useRoomReviewExport['"])/),
    ).toEqual([]);
  });

  it('leaves image capture and the share sheet to the review module', () => {
    expect(
      productionFiles(join(SRC_DIR, 'games'))
        .filter((file) =>
          /['"][^'"]*\bservices\/(?:shareImage|captureElementPng)/.test(
            readFileSync(file, 'utf-8'),
          ),
        )
        .map((file) => relative(SRC_DIR, file)),
    ).toEqual([]);
  });

  it('renders review entries only through the entry builders', () => {
    expect(violationsOutsideReview(/key:\s*(HOST_ACTION_KEYS\.review\b|['"]review['"])/)).toEqual(
      [],
    );
    expect(violationsOutsideReview(/TESTIDS\.roomReview/)).toEqual([]);
  });
});
