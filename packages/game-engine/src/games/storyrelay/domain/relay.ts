/**
 * Story Relay assembly over the shared relay chain machine.
 *
 * The machine (platform/room/relay) owns the flow logic; this module
 * binds it to Story Relay: its reason strings, its text rule (trimmed
 * non-empty, at most 50 graphemes, stored verbatim), its entry shapes,
 * its stripped previous-entry projection. Settlement is emitted when
 * the gallery begins, from the frozen participants who authored text.
 */

import {
  buildGameCompletionPayloadV2,
  type CommandContext,
  reject,
} from '../../../platform/engine';
import { buildSettleDueEffect } from '../../../platform/room/phaseDeadline';
import { createRelayAssignment } from '../../../platform/room/relay/assignment';
import {
  relayDeadline,
  type RelayExpireHooks,
  relaySettleDueEffect,
} from '../../../platform/room/relay/clock';
import {
  controlRelayGallery,
  relayRevealDuration,
  relayTextRevealDuration,
} from '../../../platform/room/relay/gallery';
import {
  decideRelayTask,
  getRelayTaskForSeat,
  type RelayTaskHooks,
} from '../../../platform/room/relay/tasks';
import type {
  RelayEventKit,
  RelayGalleryControl,
  RelaySettleIdentity,
  RelayTaskCommand,
} from '../../../platform/room/relay/types';
import { projectRelayWork, relayPromptChoices } from '../../../platform/room/relay/words';
import type { StoryRelayCommand } from '../commands/types';
import type { StoryRelayCompletionPayload } from '../publicStats';
import {
  isValidStoryRelayText,
  STORY_RELAY_GAME_TYPE,
  STORY_RELAY_MAX_PLAYERS,
  STORY_RELAY_MIN_PLAYERS,
  type StoryRelayEntry,
  type StoryRelayState,
  type StoryRelayTask,
} from '../state/types';
import {
  commitStoryRelay,
  STORY_RELAY_REASONS,
  type StoryRelayDecision,
  type StoryRelayEffect,
  type StoryRelayEvent,
} from './decision';

/** Builds a phase event; absolute deadlines are decided only by the server. */
function storyRelayPhase(
  state: StoryRelayState,
  phase: StoryRelayState['phase'],
  deadlineAt: number | null,
  stepIndex = state.stepIndex,
  gallery: StoryRelayState['gallery'] = null,
): StoryRelayEvent {
  return { type: 'storyrelay.phase.changed', phase, stepIndex, deadlineAt, gallery };
}

/** Builds the scheduled settle effect for one armed deadline, pinning the evolved phase identity. */
function storyRelaySettleDueEffect(identity: RelaySettleIdentity): StoryRelayEffect {
  return buildSettleDueEffect(STORY_RELAY_GAME_TYPE, identity);
}

/** Binds the shared machine to Story Relay's reasons, shape, events and effects. */
export function createStoryRelayRelayKit(
  state: StoryRelayState,
): RelayEventKit<StoryRelayEntry, StoryRelayEvent, StoryRelayEffect, StoryRelayCompletionPayload> {
  return {
    reasons: STORY_RELAY_REASONS,
    shape: {
      numberOfPlayers: state.config.numberOfPlayers,
      transitionDurationSeconds: state.config.transitionDurationSeconds,
      galleryItemDurationSeconds: state.config.galleryItemDurationSeconds,
    },
    revealDuration: (entry) => (entry.kind === 'text' ? relayTextRevealDuration(entry.text) : 0),
    commit: (events, effects = []) => commitStoryRelay(events, effects),
    phaseChanged: (phase, deadlineAt, stepIndex, gallery) =>
      storyRelayPhase(state, phase, deadlineAt, stepIndex, gallery),
    taskReady: (seat, isReady) => ({ type: 'storyrelay.task.ready', seat, isReady }),
    entryAppended: (chainId, entry) => ({ type: 'storyrelay.entries.appended', chainId, entry }),
    roundCompleted: (completedAt) => ({ type: 'storyrelay.round.completed', completedAt }),
    completionEffect: (payload) => ({ type: 'storyrelay.game.completed', payload }),
    settleDueEffect: storyRelaySettleDueEffect,
  };
}

/** Creates the persisted player permutation and Williams relay offsets for one round. */
export function createStoryRelayAssignment(numberOfPlayers: number, randomSeed: string) {
  return createRelayAssignment(numberOfPlayers, randomSeed, {
    seedSuffix: ':storyrelay',
    minPlayers: STORY_RELAY_MIN_PLAYERS,
    maxPlayers: STORY_RELAY_MAX_PLAYERS,
    rangeError: 'Story Relay requires 4 to 20 players',
  });
}

type StoryRelayPreviousEntry =
  { readonly kind: 'text'; readonly text: string } | { readonly kind: 'empty' };

/** Strips a previous entry to the kind and text the next author may see. */
function stripStoryRelayPreviousEntry(entry: StoryRelayEntry): StoryRelayPreviousEntry {
  return entry.kind === 'text' ? { kind: 'text', text: entry.text } : { kind: entry.kind };
}

/** Resolves a seat's current task without exposing the story's earlier entries. */
export function getStoryRelayTaskForSeat(
  state: StoryRelayState,
  seat: number,
): StoryRelayTask | null {
  const task = getRelayTaskForSeat(
    state,
    seat,
    state.config.numberOfPlayers,
    stripStoryRelayPreviousEntry,
  );
  return task === null
    ? null
    : {
        ...task,
        promptChoices:
          state.phase === 'transition' ? [] : relayPromptChoices(state, seat, task.stepIndex),
      };
}

export function projectStoryRelayStateForUser(
  state: StoryRelayState,
  userId: string,
): StoryRelayState {
  return {
    ...state,
    ...projectRelayWork<StoryRelayEntry>(state, userId, ({ id, authorSeat, submittedAt }) => ({
      id,
      authorSeat,
      submittedAt,
      kind: 'empty',
    })),
  };
}

const STORY_RELAY_TASK_HOOKS: Omit<
  RelayTaskHooks<
    StoryRelayEntry,
    StoryRelayPreviousEntry,
    StoryRelayEvent,
    StoryRelayEffect,
    StoryRelayCompletionPayload
  >,
  'validateText'
> = {
  stripPreviousEntry: stripStoryRelayPreviousEntry,
  buildEntry: (submission, seat, context) =>
    submission.kind === 'text'
      ? {
          kind: 'text',
          text: submission.text,
          id: context.commandId,
          authorSeat: seat,
          submittedAt: context.nowMs,
        }
      : {
          kind: 'empty',
          id: context.commandId,
          authorSeat: seat,
          submittedAt: context.nowMs,
        },
  onRoundCompleted: (kit, _state, _appended, nowMs) => ({
    events: [kit.roundCompleted(nowMs)],
    effects: [],
  }),
};

function buildStoryRelayCompletionPayload(
  state: StoryRelayState,
  nowMs: number,
): StoryRelayCompletionPayload | null {
  if (state.roundId === null) throw new Error('Story Relay completion requires a round');
  const paragraphsBySeat = new Map<number, number>();
  for (const entry of state.chains.flatMap((chain) => chain.entries)) {
    if (entry.kind === 'text') {
      paragraphsBySeat.set(entry.authorSeat, (paragraphsBySeat.get(entry.authorSeat) ?? 0) + 1);
    }
  }
  const humans = state.participants
    .toSorted((left, right) => left.seat - right.seat)
    .flatMap((participant) =>
      participant.userId !== null ? [{ seat: participant.seat, userId: participant.userId }] : [],
    );
  const stats = humans.map(({ userId, seat }) => ({
    userId,
    gamesPlayed: 1 as const,
    paragraphsSubmitted: paragraphsBySeat.get(seat) ?? 0,
  }));
  return buildGameCompletionPayloadV2({
    roundId: state.roundId,
    completedAt: nowMs,
    humans,
    minimumHumanPlayers: STORY_RELAY_MIN_PLAYERS,
    playerCount: state.participants.length,
    includeSeat: (human) => paragraphsBySeat.has(human.seat),
    stats,
  });
}

type TaskCommand = Extract<
  StoryRelayCommand,
  {
    readonly type:
      'storyrelay.task.ready.set' | 'storyrelay.text.submit' | 'storyrelay.task.empty.submit';
  }
>;

/** Prompt matching is literal, independent of the segment length and blank-text checks. */
export function matchesStoryRelayPrompt(
  draft: { readonly text: string; readonly prompt?: string },
  choices: readonly string[],
): boolean {
  const { prompt, text } = draft;
  return choices.length === 0
    ? prompt === undefined
    : prompt !== undefined && choices.includes(prompt) && text.includes(prompt);
}

/** Decides authenticated readiness or final text, rejecting stale task identity and duplicate submissions. */
export function decideStoryRelayTask(
  state: StoryRelayState,
  command: TaskCommand,
  context: CommandContext,
): StoryRelayDecision {
  const identity = {
    roundId: command.roundId,
    stepIndex: command.stepIndex,
    chainId: command.chainId,
  };
  const relayCommand: RelayTaskCommand =
    command.type === 'storyrelay.task.ready.set'
      ? { ...identity, kind: 'ready', isReady: command.isReady }
      : command.type === 'storyrelay.text.submit'
        ? { ...identity, kind: 'text', text: command.text }
        : { ...identity, kind: 'empty' };
  return decideRelayTask(createStoryRelayRelayKit(state), state, relayCommand, context, {
    ...STORY_RELAY_TASK_HOOKS,
    validateText: (text, seat) =>
      command.type === 'storyrelay.text.submit' &&
      isValidStoryRelayText(text) &&
      matchesStoryRelayPrompt(command, relayPromptChoices(state, seat, state.stepIndex)),
  });
}

const STORY_RELAY_GALLERY_CONTROLS: Readonly<Record<string, RelayGalleryControl>> = {
  'storyrelay.gallery.pause': 'pause',
  'storyrelay.gallery.resume': 'resume',
  'storyrelay.gallery.advance': 'advance',
  'storyrelay.gallery.rewind': 'rewind',
  'storyrelay.gallery.finish': 'finish',
};

/** Applies host playback controls after the caller has checked host and revision. */
export function controlStoryRelayGallery(
  state: StoryRelayState,
  type: string,
  nowMs: number,
): StoryRelayDecision {
  const control = STORY_RELAY_GALLERY_CONTROLS[type];
  if (control === undefined) return reject(STORY_RELAY_REASONS.phase);
  return controlRelayGallery(createStoryRelayRelayKit(state), state, control, nowMs);
}

/**
 * Story Relay transition continuation: once the round has completed,
 * expiry enters the gallery and settles rewards; otherwise it opens the next step.
 */
export const STORY_RELAY_EXPIRE_HOOKS: RelayExpireHooks<
  StoryRelayEntry,
  StoryRelayEvent,
  StoryRelayEffect,
  StoryRelayState
> = {
  resolveTransition: (kit, state, nowMs) => {
    if (state.completedAt !== null) {
      const isPlaying = state.config.galleryItemDurationSeconds !== null;
      const revealDurationMs = relayRevealDuration(kit, state, 0);
      const deadlineAt = relayDeadline(
        nowMs + revealDurationMs,
        state.config.galleryItemDurationSeconds,
      );
      const settleEffect = relaySettleDueEffect(kit, state, state.stepIndex, deadlineAt);
      const effects: StoryRelayEffect[] = [];
      if (settleEffect !== null) effects.push(settleEffect);
      if (state.revealSettlementPending) {
        const payload = buildStoryRelayCompletionPayload(state, nowMs);
        if (payload !== null) effects.push(kit.completionEffect(payload));
      }
      return kit.commit(
        [
          kit.phaseChanged('gallery', deadlineAt, state.stepIndex, {
            position: 0,
            revealedPosition: 0,
            isPlaying,
            remainingMs: null,
            revealStartedAt: nowMs,
            revealDurationMs,
          }),
        ],
        effects,
      );
    }
    const deadlineAt = relayDeadline(nowMs, state.config.writingDurationSeconds);
    const settleEffect = relaySettleDueEffect(kit, state, state.stepIndex + 1, deadlineAt);
    const effects: StoryRelayEffect[] = [];
    if (settleEffect !== null) effects.push(settleEffect);
    return kit.commit(
      [kit.phaseChanged('answering', deadlineAt, state.stepIndex + 1, null)],
      effects,
    );
  },
};
