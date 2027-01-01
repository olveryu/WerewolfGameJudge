/**
 * Cross-game review （本局复盘） contract: a game turns its state into a
 * declarative document; the platform renders that one document in the
 * room and as the shared image, and owns the whole export flow.
 *
 * Games own facts and copy — every Chinese string inside a document comes
 * from the game. The
 * platform owns the review's name and share title (`reviewCopy.ts`),
 * layout, colors and flow. The block
 * vocabulary is closed: the renderer switches over `ReviewBlock['kind']`
 * exhaustively, and a game that needs a new expression extends the
 * vocabulary here first (docs/game-review-share-design.md §3, §4).
 */

import type { ActionDrawing } from '@/components/ActionArt';
import type { RolePortraitImage } from '@/components/RolePortrait';
import type { DrawingReactionCounts } from '@/features/drawing/model/drawingReactions';
import type {
  DrawingPerson,
  DrawingResult,
  DrawingStanding,
} from '@/features/drawing/model/drawingResult';
import type { TeamTone } from '@/theme/colors';

import type { JournalComparisonModel } from '../components/JournalComparison';
import type { JournalVerdictModel } from '../components/JournalVerdict';
import type { PublicBallot } from '../components/PublicBallots';
import type { CardRankingRow, RoomRankingRow } from '../components/RoomRanking';
import type { TeamScore } from '../components/TeamResults';
import type { WordEntryData } from '../components/WordEntry';
import type { BoardInfoSection } from '../model/BoardInfoSection';
import type { RelayLeg, RelayWork } from '../model/galleryRelay';
import type { RoomRankingAvatar } from '../model/rankingAvatar';
import type { RoomTrack } from '../model/RoomBoardStatus';
import type { RoomViewer } from '../model/RoomViewer';

/**
 * Semantic tones. Games map their own vocabulary onto them (a werewolf is
 * `evil`, a blank card `special`); only the platform turns a tone into a
 * color, so no game word ever reaches the shared layer.
 */
export type ReviewTone =
  | 'neutral'
  | 'good'
  | 'evil'
  | 'special'
  | 'out'
  | 'highlight'
  | 'muted'
  /** The two sides of a team game (decrypto's blue and purple), drawn in the room's team ink. */
  | TeamTone;

/**
 * One inline element of a line. Consecutive `text` inlines flow as one
 * sentence (a toned word stays inside the sentence); a `seat` medal or a
 * `tag` sits between text runs as its own element.
 */
export type ReviewInline =
  | { readonly kind: 'text'; readonly text: string; readonly tone: ReviewTone }
  | {
      readonly kind: 'seat';
      readonly seat: number;
      readonly tone: ReviewTone;
      readonly avatar?: RoomRankingAvatar;
    }
  | { readonly kind: 'tag'; readonly text: string; readonly tone: ReviewTone };

/** One run of a hero headline: words, or a display-size figure （昨夜 <2> 人出局）. */
export type ReviewHeadlineRun =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'figure'; readonly text: string; readonly tone: ReviewTone };

/** A seat stamped under the hero: medal, title line, caption, optional note. */
export interface ReviewStamp {
  readonly seat: number;
  readonly tone: ReviewTone;
  readonly title: string;
  readonly caption: string;
  readonly note: string | null;
}

export interface ReviewLabeledValue {
  readonly label: string;
  readonly value: string;
  readonly illustration?: string;
  readonly flag?: TeamTone;
}

export interface ReviewFact extends ReviewLabeledValue {
  readonly number?: number;
  readonly tone?: ReviewTone;
  readonly counters?: readonly string[];
  readonly suffix?: string;
  readonly portraits?: readonly { readonly image: RolePortraitImage; readonly label: string }[];
}

export interface ReviewTrailItem {
  readonly label: string;
  readonly status: string;
  readonly illustration: string | null;
  readonly marker: string;
}

export interface ReviewParticipant {
  readonly seat: number;
  readonly tone: 'good' | 'evil' | TeamTone | 'neutral';
}

export interface ReviewDecision {
  readonly author: ReviewParticipant;
  readonly label: string;
  readonly members: readonly ReviewParticipant[];
  readonly result: { readonly text: string; readonly tone: ReviewTone };
  readonly counts: readonly { readonly text: string; readonly illustration?: string }[];
}

export type ReviewGroupRow =
  | { readonly cells: readonly ReviewInline[]; readonly isDimmed: boolean }
  | { readonly decision: ReviewDecision; readonly ballots?: readonly PublicBallot[] };

export interface ReviewGroup {
  readonly title: string;
  readonly railTone: ReviewTone;
  readonly tag: { readonly text: string; readonly tone: ReviewTone } | null;
  readonly rows: readonly ReviewGroupRow[];
  readonly footnote: string | null;
  readonly cards?: { readonly label: string; readonly images: readonly string[] };
}

export interface ReviewRosterRow {
  readonly seat: number;
  readonly seatTone: ReviewTone;
  /** Public seat avatar, omitted for reports that identify seats by medal alone. */
  readonly avatar?: RoomRankingAvatar;
  /** The player's display name; null where the game identifies seats by role only. */
  readonly name: string | null;
  readonly role: string;
  readonly portrait?: RolePortraitImage;
  /** A fact independent of the result, such as an execution or a placement. */
  readonly tag?: { readonly text: string; readonly tone: ReviewTone };
  readonly detail?: string;
  readonly status: string;
  readonly statusTone: ReviewTone;
  /** An eliminated seat; keep names and roles legible. */
  readonly isOut: boolean;
}

export interface ReviewTransferPlayer {
  readonly seat: number;
  readonly name: string;
  readonly avatar: RoomRankingAvatar;
  readonly label: string;
}

/** Only the information disclosed to this viewer, including the accessible summary. */
export interface ReviewTransfer {
  readonly heading: string;
  readonly timing: string;
  readonly from: ReviewTransferPlayer;
  readonly to: ReviewTransferPlayer;
  readonly action: string;
  readonly illustration: string;
  readonly summary: string;
  readonly footer: {
    readonly illustration: string;
    readonly label: string;
    readonly result: string | null;
  };
}

/** One step on a timeline rail: an optional title, then lines of inline content. */
export interface ReviewTimelineStep {
  readonly ballots?: readonly PublicBallot[];
  /** Structured action layout; the full sentence remains the text representation. */
  readonly action?: {
    readonly actor: readonly ReviewInline[];
    readonly outcome: readonly ReviewInline[];
  };
  readonly illustration?: string;
  readonly note?: string;
  readonly verdicts?: readonly {
    readonly heading: string;
    readonly rows: readonly (JournalVerdictModel & { readonly mark: boolean })[];
  }[];
  readonly drawing?: ActionDrawing;
  /** One count per leading tally line. Notes following the counts have no bar. */
  readonly counts?: readonly number[];
  readonly comparisons?: readonly JournalComparisonModel[];
  readonly title: string | null;
  readonly tone: ReviewTone;
  readonly lines: readonly (readonly ReviewInline[])[];
  readonly transfer?: ReviewTransfer;
}

export interface ElectionRow {
  readonly number: number;
  readonly president: number;
  readonly chancellor: number;
  readonly counts: string;
  readonly outcome: string;
  readonly tone: ReviewTone;
  readonly ballots?: readonly PublicBallot[];
}

export interface ReviewPortraitSeat extends ReviewParticipant {
  readonly portrait: RolePortraitImage;
  readonly label: string;
}

/** One ranked row. The game decides the rank (ties share a rank) and formats the score. */
export type PublicRankingRow = Omit<RoomRankingRow, 'detail' | 'isSelf' | 'avatar'> & {
  readonly avatar: RoomRankingAvatar;
  readonly detail: string;
};

export interface ReviewScoreRow {
  readonly avatar?: RoomRankingAvatar;
  readonly rank: number;
  readonly seat: number;
  readonly name: string;
  /** Optional secondary line shown below the player's name. */
  readonly detail?: string;
  readonly scoreText: string;
  readonly tag: { readonly text: string; readonly tone: ReviewTone } | null;
}

/**
 * The result of loading one image. `unavailable` is a final, honest state
 * (the media expired) that renders the game's message and never blocks an
 * export; a rejected load is a failure the reader can retry.
 */
export type ReviewImageLoadResult =
  | { readonly kind: 'loaded'; readonly dataUri: string }
  | { readonly kind: 'unavailable'; readonly message: string };

export type ReviewBlock =
  | {
      readonly kind: 'configuration';
      readonly sections: readonly BoardInfoSection[];
    }
  | { readonly kind: 'tracks'; readonly tracks: readonly RoomTrack[] }
  /** Conclusion: headline, stamped seats, byline. */
  | {
      readonly kind: 'hero';
      readonly illustration?: string;
      readonly headline: readonly ReviewHeadlineRun[];
      readonly tone: ReviewTone;
      readonly stamps: readonly ReviewStamp[];
      readonly byline: string | null;
    }
  /** A strip of headline numbers: 成功 3 · 失败 2 · 否决 1. */
  | { readonly kind: 'stats'; readonly items: readonly ReviewLabeledValue[] }
  | { readonly kind: 'teamScores'; readonly items: readonly TeamScore[] }
  /** A section title with a rule. */
  | {
      readonly kind: 'section';
      readonly title: string;
      readonly illustration?: string;
      readonly ordinal?: string;
    }
  | { readonly kind: 'trail'; readonly items: readonly ReviewTrailItem[] }
  | {
      readonly kind: 'encounter';
      readonly source: ReviewPortraitSeat;
      readonly target: ReviewPortraitSeat;
      readonly result: string;
      readonly tone: ReviewTone;
      readonly caption: string;
    }
  /** A perforation between the report body and its appendix. */
  | { readonly kind: 'divider' }
  | {
      readonly kind: 'drawingStandings';
      readonly rows: readonly DrawingStanding[];
      readonly counts: DrawingReactionCounts;
    }
  | {
      readonly kind: 'drawingResult';
      readonly result: DrawingResult;
      readonly counts: DrawingReactionCounts;
    }
  | {
      readonly kind: 'ranking';
      readonly variant: 'standings' | 'final';
      readonly rows: readonly PublicRankingRow[];
    }
  | {
      readonly kind: 'cardRanking';
      readonly rows: readonly CardRankingRow[];
      readonly note: string;
    }
  | { readonly kind: 'words'; readonly entry: WordEntryData; readonly outcome?: string }
  /** Railed groups of rows: one quest, one actor, one proposal list. */
  | { readonly kind: 'groups'; readonly groups: readonly ReviewGroup[] }
  /** The identity wall. */
  | { readonly kind: 'roster'; readonly columns: 1 | 2; readonly rows: readonly ReviewRosterRow[] }
  /** Key-value facts from play. */
  | {
      readonly kind: 'facts';
      readonly items: readonly ReviewFact[];
      readonly layout?: { readonly columns: number; readonly headings: readonly string[] };
    }
  /** Ordered steps behind a dotted rail: night actions, elimination order, picks. */
  | { readonly kind: 'timeline'; readonly steps: readonly ReviewTimelineStep[] }
  | { readonly kind: 'elections'; readonly steps: readonly ElectionRow[]; readonly mode: string }
  | {
      readonly kind: 'policies';
      readonly cards: readonly {
        readonly image: string;
        readonly label: string;
        readonly source: string;
      }[];
    }
  | {
      readonly kind: 'powers';
      readonly actions: readonly {
        readonly actor: readonly ReviewInline[];
        readonly target: readonly ReviewInline[];
        readonly drawing: ActionDrawing;
        readonly label: string;
      }[];
    }
  /** A ranking. */
  | {
      readonly kind: 'scoreboard';
      readonly rows: readonly ReviewScoreRow[];
      readonly highlightThrough?: number;
    }
  /**
   * Body text, optionally labelled （第 2 棒 · 小明）; `isMissing` marks the game's
   * placeholder for an absent contribution.
   */
  | {
      readonly kind: 'paragraph';
      readonly relay?: RelayLeg;
      readonly caption: string | null;
      readonly text: string;
      readonly isMissing: boolean;
    }
  /**
   * A drawing labelled by its caption. The platform loads it, shows
   * loading/failure/retry and gates the export on it.
   */
  | {
      readonly kind: 'image';
      readonly relay?: RelayLeg;
      readonly credit?: { readonly label: string; readonly artist: DrawingPerson };
      readonly assetId: string;
      readonly caption: string;
      readonly aspectRatio: number;
      readonly load: (signal: AbortSignal) => Promise<ReviewImageLoadResult>;
      readonly replay?: {
        readonly game: 'drawguess' | 'drawbluff' | 'pictionary';
        readonly roomCode: string;
      };
    };

export type ReviewImageBlock = Extract<ReviewBlock, { readonly kind: 'image' }>;

export interface RoomReviewPage {
  readonly key: string;
  /** Stable across all parts of the same album/story, independent of page numbering. */
  readonly relay?: RelayWork;
  readonly continuation?: { readonly part: number; readonly total: number };
  /** Page label when the document has several pages （第 1 篇 · 小明的画册）; null on a single page. */
  readonly label: string | null;
  readonly blocks: readonly ReviewBlock[];
}

export interface RoomReviewDocument {
  /** Illustrated journal on both surfaces; other documents keep the verdict ticket. */
  readonly presentation?: 'journal';
  /** The game round this document reviews; part of the export cache scope. */
  readonly roundKey: string;
  /** Masthead kicker on every surface （第一夜 · 夜报）. */
  readonly kicker: string;
  readonly nightReport?: {
    readonly room: string;
    readonly table: string;
  };
  /** Image file name stem `${gameType}-${roomCode}-${roundTag}`; pages append `-p<n>`. */
  readonly fileStem: string;
  /** A game-specific notice, never a generated attribution. */
  readonly footer?: string;
  readonly pages: readonly RoomReviewPage[];
}

/** Whether this viewer may export the document they can read. */
export type RoomReviewSharing =
  { readonly isAllowed: true } | { readonly isAllowed: false; readonly reason: string };

/** An ask-before-viewing shown before the dialog opens （a mid-game review warns about spoilers）. */
export interface RoomReviewConfirmation {
  /** The view action label; the question title is derived from it. */
  readonly label: string;
  readonly body: string;
}

export type RoomReviewAvailability =
  /** Nothing to review yet: no entry renders. */
  | { readonly kind: 'notEnded' }
  /** A review exists but this viewer may not read it: the entry renders disabled with the reason. */
  | { readonly kind: 'notPermitted'; readonly reason: string }
  | {
      readonly kind: 'available';
      readonly document: RoomReviewDocument;
      readonly sharing: RoomReviewSharing;
      readonly confirmation: RoomReviewConfirmation | null;
    };

export interface RoomReviewInput<TState> {
  readonly state: TState;
  readonly viewer: RoomViewer;
  readonly roomCode: string;
}

/**
 * A game's review contribution, declared once in its client module.
 * `resolve` is pure: the same input yields a structurally equal result.
 * A finished round missing a fact it must have is a construction error and
 * throws instead of rendering a placeholder.
 */
export interface RoomReviewContribution<TState> {
  readonly resolve: (input: RoomReviewInput<TState>) => RoomReviewAvailability;
}
