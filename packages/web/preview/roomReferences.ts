import type { GameType } from '../../game-engine/src/platform/protocol/gameTypes';
import { UNDERCOVER_TEST_WORD_PAIR } from '../src/test-utils/undercoverState';
import * as rooms from './room-fixtures';

/** Explicit recipes, including the otherwise indistinguishable first/return and actor variants. */
const cases = {
  avalon: {
    nomination: rooms.avalonNominationFixture,
    rejected: rooms.avalonRejectedProposalFixture,
    ended: rooms.avalonEndedFixture,
    assassin: rooms.avalonAssassinFixture,
    vote: rooms.avalonVoteFixture,
    quest: rooms.avalonQuestFixture,
    viewing: rooms.avalonViewingFixture,
  },
  werewolf: {
    night: rooms.werewolfTwelveSeatNightFixture,
    seer: rooms.werewolfSeerChoosingFixture,
    result: rooms.werewolfSeerResultFixture,
    first: () => rooms.werewolfAvengerViewingFixture('first'),
    review: () => rooms.werewolfAvengerViewingFixture('review'),
    witch: rooms.werewolfWitchFixture,
    treasure: rooms.werewolfTreasureMasterFixture,
    closing1: () => rooms.werewolfEndedFixture(1),
    closing2: () => rooms.werewolfEndedFixture(2),
    ended: () => rooms.werewolfEndedFixture(),
    sheriff: rooms.werewolfSheriffVoteFixture,
    sheriffEnded: rooms.werewolfSheriffEndedFixture,
    masked: rooms.werewolfMaskedManEndedFixture,
    maskedDay: rooms.werewolfMaskedManSheriffDayFixture,
    nomination: rooms.werewolfNominationFixture,
  },
  fibking: {
    viewing: rooms.fibkingViewingFixture,
    ended: rooms.fibkingEndedFixture,
    observer: rooms.fibkingSpectatorEndedFixture,
  },
  secrethitler: {
    viewing: rooms.secrethitlerViewingFixture,
    executive: rooms.secrethitlerExecutiveFixture,
    voting: rooms.secrethitlerVotingFixture,
    legislative: rooms.secrethitlerLegislativeFixture,
    peek: rooms.secrethitlerPolicyPeekFixture,
  },
  undercover: {
    ...Object.fromEntries(
      (['civilian', 'undercover', 'blank'] as const).map((role) => [
        role,
        () => rooms.undercoverViewingFixture(role, UNDERCOVER_TEST_WORD_PAIR),
      ]),
    ),
    ...Object.fromEntries(
      rooms.UNDERCOVER_LONG_WORD_PAIRS.map(([length, pair]) => [
        `word-${length}`,
        () => rooms.undercoverViewingFixture('civilian', pair),
      ]),
    ),
  },
  drawguess: {
    drawing: () => rooms.drawGuessAnsweringFixture(),
    reacted: () => rooms.drawGuessAnsweringFixture({ hostReaction: 'flower' }),
    round: () => rooms.drawGuessRoundEndFixture(),
    flower: () => rooms.drawGuessRoundEndFixture({ hostReaction: 'flower' }),
    drawer: () => rooms.drawGuessRoundEndFixture({ viewer: 'drawer' }),
    ended: rooms.drawGuessEndedFixture,
    empty: () => rooms.drawGuessAnsweringFixture({ numberOfPlayers: 10 }),
    'eight-long-guesses': () =>
      rooms.drawGuessAnsweringFixture({
        numberOfPlayers: 10,
        wrongGuesses: rooms.DRAWGUESS_EIGHT_LONG_WRONG_GUESSES,
      }),
    'max-name-long-guess': () =>
      rooms.drawGuessAnsweringFixture({
        numberOfPlayers: 10,
        thirdPlayerName: rooms.DRAWGUESS_MAX_NAME,
        wrongGuesses: rooms.DRAWGUESS_EIGHT_LONG_WRONG_GUESSES.slice(0, 1),
      }),
    long: () =>
      rooms.drawGuessAnsweringFixture({ wrongGuesses: rooms.DRAWGUESS_LONG_WRONG_GUESSES }),
  },
  decrypto: {
    round2: rooms.decryptoRoundTwoFixture,
    ...Object.fromEntries(
      (['typical', 'extreme', 'round1'] as const).map((data) => [
        `encrypt-${data}`,
        () => rooms.decryptoEncryptFixture({ data }),
      ]),
    ),
    ...Object.fromEntries(
      (['typical', 'round1', 'round2', 'long', 'extreme'] as const).map((data) => [
        `decode-${data}`,
        () => rooms.decryptoDecodeFixture({ data }),
      ]),
    ),
    purple: () => rooms.decryptoDecodeFixture({ data: 'round2', viewerTeam: 'purple' }),
    ...Object.fromEntries(
      (['round2', 'typical'] as const).map((data) => [
        `intercept-${data}`,
        () => rooms.decryptoInterceptFixture({ data }),
      ]),
    ),
    ...Object.fromEntries(
      (['encrypt', 'guess'] as const).map((step) => [
        `observer-${step}`,
        () => rooms.decryptoSpectatorFixture({ step }),
      ]),
    ),
    waiting: rooms.decryptoWaitingFixture,
    ...Object.fromEntries(
      (['tiebreakRound2', 'tiebreakRound8'] as const).map((data) => [
        data,
        () => rooms.decryptoTiebreakFixture({ data }),
      ]),
    ),
    reveal: () => rooms.decryptoRoundResultFixture({ stopAt: 'reveal' }),
    result: () => rooms.decryptoRoundResultFixture(),
    result2: () => rooms.decryptoRoundResultFixture({ data: 'roundTwoResult' }),
    player: rooms.decryptoRoundResultPlayerFixture,
    ended: rooms.decryptoEndedFixture,
    shared: rooms.decryptoSharedEndedFixture,
    ...Object.fromEntries(
      (['decode', 'intercept'] as const).map((kind) => [
        kind,
        () => rooms.decryptoGuessFixture(kind),
      ]),
    ),
    ...Object.fromEntries(
      (['first', 'second'] as const).map((turn) => [
        turn,
        () => rooms.decryptoTiebreakJudgeFixture(turn),
      ]),
    ),
  },
  spotmatch: { playing: rooms.spotmatchPlayingFixture, ended: rooms.spotmatchEndedFixture },
  pictionary: {
    second: rooms.pictionaryGuessStepFixture,
    ...Object.fromEntries(
      (
        [
          'prompt',
          'prompt-ready',
          'bank-prompt',
          'bank-collecting',
          'collecting',
          'draw',
          'guess',
          'guess-missed',
          'transition',
          'transition-last',
          'gallery',
          'ended',
        ] as const
      ).map((id) => [id, () => rooms.pictionaryScreenFixture(id)]),
    ),
  },
  storyrelay: {
    second: rooms.storyRelaySecondStepFixture,
    ...Object.fromEntries(
      (
        [
          'write-open',
          'bank-open',
          'bank-finalizing',
          'bank-collecting',
          'write-ending',
          'write-ready',
          'collecting',
          'countdown',
          'transition',
          'transition-last',
          'gallery',
          'ended',
        ] as const
      ).map((id) => [id, () => rooms.storyRelayScreenFixture(id)]),
    ),
  },
  toolbox: { identity: rooms.toolboxIdentityActiveFixture },
} satisfies Partial<Record<GameType, Record<string, () => rooms.RoomFixture>>>;

const registry = new Map<string, Map<string, () => rooms.RoomFixture>>();
for (const [game, builders] of Object.entries(cases)) {
  registry.set(game, new Map(Object.entries(builders).map(([id, build]) => [`ref-${id}`, build])));
}

export function roomReferences(game: string) {
  return Array.from(registry.get(game)?.keys() ?? [], (id) => ({
    id,
    label: `实拍 · ${id.slice(4)}`,
  }));
}

export function roomReference(game: string, id: string) {
  const build = registry.get(game)?.get(id);
  if (!build) throw new Error(`Unregistered Playground reference: ${game}/${id}`);
  const fixture = build();
  const { state, identity } = fixture;
  if (
    state.gameType !== game ||
    state.roomCode !== identity.roomCode ||
    state.hostUserId !== identity.hostUserId
  )
    throw new Error(`Invalid Playground fixture identity: ${game}/${id}`);
  return { ...fixture, recipe: id };
}
