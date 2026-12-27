/** Acceptance G1 and G2: what each viewer receives, read from the decoded wire view. */

import { describe, expect, it } from 'vitest';

import { REASON_NOT_HOST } from '../../../platform/protocol/reasons';
import { FOREHEAD_REASONS } from '../domain/decision';
import { projectForeheadStateForUser } from '../domain/visibility';
import { normalizeForeheadState } from '../state/normalize';
import type { ForeheadState } from '../state/types';
import type { ForeheadSeatPanel, ForeheadView } from '../state/view';
import { endedResult, playingMatch, startTable, startTableAt, viewFor } from './table';

function playingView(view: ForeheadView) {
  if (view.phase.kind !== 'playing') throw new Error(`Not playing: ${view.phase.kind}`);
  return view.phase;
}

function panelOf(view: ForeheadView): ForeheadSeatPanel {
  const { self } = playingView(view);
  if (self.kind === 'spectator' || self.kind === 'removed')
    throw new Error(`No panel: ${self.kind}`);
  return self;
}

function activePanel(panel: ForeheadSeatPanel | undefined) {
  if (panel?.kind !== 'active') throw new Error(`Not active: ${panel?.kind}`);
  return panel;
}

/** The exact bytes one account is sent. */
const wireFor = (state: ForeheadState, userId: string) =>
  JSON.stringify(projectForeheadStateForUser(state, userId));

/** A distractor of this seat that nobody has guessed or crossed out. */
function untouchedDistractor(state: ForeheadState, seat: number): string {
  const { players } = playingMatch(state);
  const answers = players.map((player) => player.answerId);
  return players[seat]!.candidateIds.find(
    (id) =>
      !answers.includes(id) &&
      players.every((player) => !player.wrongIds.includes(id) && !player.excludedIds.includes(id)),
  )!;
}

/**
 * Swaps one seat's answer with one of its distractors and fixes every other hand to match: the
 * same table in that seat's eyes, with another card on its forehead. The result is a state the
 * game could really be in, or the swap fails.
 */
function swapAnswer(
  state: ForeheadState,
  seat: number,
  nextAnswer = untouchedDistractor(state, seat),
): ForeheadState {
  const match = playingMatch(state);
  const target = match.players[seat]!;
  return normalizeForeheadState({
    ...state,
    phase: {
      kind: 'playing',
      match: {
        ...match,
        players: match.players.map((player) =>
          player.seat === seat
            ? { ...player, answerId: nextAnswer }
            : {
                ...player,
                candidateIds: player.candidateIds.map((id) =>
                  id === nextAnswer ? target.answerId : id,
                ),
              },
        ),
      },
    },
  });
}

describe('Forehead human views', () => {
  it('shows a guessing seat its 24 cards, its wrong and crossed-out cards and the other identities only', () => {
    const table = startTableAt(1);
    table.ask(true);
    const wrong = table.miss();
    const [crossed] = table.distractorsOf(1).filter((id) => id !== wrong);
    table.marks(1, [crossed!]);
    const view = viewFor(table.state, 'u1');
    const { players } = table.match;
    expect(Object.keys(view).sort()).toEqual(
      ['config', 'gameSequence', 'gameType', 'hostUserId', 'phase', 'roomCode', 'roster'].sort(),
    );
    expect(panelOf(view)).toEqual({
      kind: 'active',
      seat: 1,
      candidateIds: players[1]!.candidateIds,
      wrongIds: [wrong],
      excludedIds: [crossed],
      others: [0, 2, 3].map((seat) => ({ seat, cardId: players[seat]!.answerId })),
    });
    expect(playingView(view).controlled).toEqual([]);
    // Everyone else learns the totals, not the cards: their own panel holds their own marks alone.
    for (const userId of ['host', 'u2']) {
      expect(panelOf(viewFor(table.state, userId))).toMatchObject({
        wrongIds: [],
        excludedIds: [],
      });
    }
  });

  it('puts the same public board in front of everyone: the step of the turn and each seat’s totals', () => {
    const table = startTableAt(1);
    const viewers = ['host', 'u1', 'u2', 'outsider'];
    const boards = () => viewers.map((userId) => playingView(viewFor(table.state, userId)).board);
    const seats = (seat1: { penalty: number; ruledOutCount: number }) =>
      [0, 1, 2, 3].map((seat) => ({
        seat,
        displayName: `P${seat}`,
        isBot: false,
        status: 'active',
        isRemoved: false,
        ...(seat === 1 ? seat1 : { penalty: 0, ruledOutCount: 0 }),
      }));
    const turn = { themes: ['animals'], lap: 1 };
    const dealt = { ...turn, turnSequence: 1, currentSeat: 1, step: 'ask' };
    expect(boards()).toEqual(
      viewers.map(() => ({ ...dealt, seats: seats({ penalty: 0, ruledOutCount: 0 }) })),
    );
    table.ask(true);
    table.marks(1, table.distractorsOf(1).slice(-2));
    expect(boards()).toEqual(
      viewers.map(() => ({
        ...dealt,
        step: 'guess',
        seats: seats({ penalty: 1, ruledOutCount: 2 }),
      })),
    );
    table.miss();
    // One question and one wrong card; the wrong card and the two crossed out are put aside.
    expect(boards()).toEqual(
      viewers.map(() => ({
        ...turn,
        turnSequence: 2,
        currentSeat: 2,
        step: 'ask',
        seats: seats({ penalty: 2, ruledOutCount: 3 }),
      })),
    );
  });

  it('cannot tell a guessing viewer their own card: swapping it leaves the view identical', () => {
    for (const humans of [4, 2]) {
      const table = startTable({ humans });
      table.idleTo(0);
      table.ask(true);
      table.miss();
      // Seat 1 is in the middle of its turn, its question settled and its guess to come.
      table.ask(false);
      for (const seat of Array.from({ length: humans }, (_, index) => index)) {
        const swapped = swapAnswer(table.state, seat);
        expect(playingMatch(swapped).players[seat]!.answerId).not.toBe(
          table.match.players[seat]!.answerId,
        );
        const userId = table.seatUser(seat);
        expect(wireFor(swapped, userId)).toBe(wireFor(table.state, userId));
        expect(wireFor(table.state, userId)).not.toContain('answerId');
        // The swap is real: another guessing seat does see it.
        const other = table.seatUser(seat === 0 ? 1 : 0);
        expect(wireFor(swapped, other)).not.toBe(wireFor(table.state, other));
      }
    }
  });

  it('gives nothing away through a viewer’s own notes, whether or not its card is crossed out', () => {
    const table = startTableAt(2);
    const { answerId } = table.match.players[1]!;
    const [crossed, open] = table.distractorsOf(1);
    table.marks(1, [answerId, crossed!]);
    // Either crossed-out card, or one left open, could be the answer for all the view tells.
    for (const nextAnswer of [crossed!, open!]) {
      const swapped = swapAnswer(table.state, 1, nextAnswer);
      expect(playingMatch(swapped).players[1]).toMatchObject({
        answerId: nextAnswer,
        excludedIds: [answerId, crossed],
      });
      expect(wireFor(swapped, 'u1')).toBe(wireFor(table.state, 'u1'));
      expect(wireFor(swapped, 'u2')).not.toBe(wireFor(table.state, 'u2'));
    }
  });

  it('gives spectators and a host who only manages no card at all', () => {
    const table = startTableAt(0, { config: { numberOfPlayers: 2 }, isHostSeated: false });
    table.turn({ asked: true, guess: 'wrong' });
    table.marks(0, table.distractorsOf(0).slice(-2));
    for (const userId of ['host', 'outsider']) {
      const view = playingView(viewFor(table.state, userId));
      expect(view.self).toEqual({ kind: 'spectator' });
      expect(view.controlled).toEqual([]);
      expect(view.board.seats.map((seat) => seat.ruledOutCount)).toEqual([3, 0]);
      // No card id, and no list a card id could be in.
      expect(JSON.stringify(view)).not.toMatch(/"[AIJ]\d\d"|Ids|others/);
    }
  });

  it('reveals a solved seat its own card beside its cards, left as it marked them', () => {
    const table = startTableAt(1);
    const { answerId } = table.match.players[1]!;
    table.ask(false);
    const wrong = table.miss();
    const [crossed] = table.distractorsOf(1).filter((id) => id !== wrong);
    table.marks(1, [crossed!, answerId]);
    table.idleTo(1);
    table.turn({ asked: true, guess: 'right' });
    const { players } = table.match;
    expect(panelOf(viewFor(table.state, 'u1'))).toEqual({
      kind: 'solved',
      seat: 1,
      cardId: answerId,
      candidateIds: players[1]!.candidateIds,
      wrongIds: [wrong],
      excludedIds: [crossed],
      others: [0, 2, 3].map((seat) => ({ seat, cardId: players[seat]!.answerId })),
    });
    expect(playingView(viewFor(table.state, 'host')).board.seats[1]).toEqual({
      seat: 1,
      displayName: 'P1',
      isBot: false,
      status: 'solved',
      isRemoved: false,
      penalty: 2,
      ruledOutCount: 2,
    });
  });

  it('drops a removed player to public progress at once while the others keep the identity', () => {
    const table = startTable();
    table.idleTo(1);
    table.ask(true);
    table.miss();
    table.marks(1, table.distractorsOf(1).slice(-2));
    table.remove(1);
    const view = playingView(viewFor(table.state, 'u1'));
    expect(view.self).toEqual({ kind: 'removed' });
    expect(view.controlled).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/"[AIJ]\d\d"|Ids|others/);
    expect(activePanel(panelOf(viewFor(table.state, 'u2'))).others).toContainEqual({
      seat: 1,
      cardId: table.match.players[1]!.answerId,
    });
    // What the seat had done stays on the board for the others to read.
    expect(view.board.seats[1]).toEqual({
      seat: 1,
      displayName: 'P1',
      isBot: false,
      status: 'exited',
      isRemoved: true,
      penalty: 2,
      ruledOutCount: 3,
    });
  });

  it('opens every identity to everyone at the end and nothing of it in the next lobby', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.marks(0, table.distractorsOf(0).slice(0, 2));
    table.turn({ asked: true, guess: 'right' });
    table.turn({ asked: false, guess: 'right' });
    for (const userId of ['host', 'u1', 'outsider']) {
      const { phase } = viewFor(table.state, userId);
      expect(phase).toEqual({ kind: 'ended', result: endedResult(table.state) });
      // The review tells what each seat was and what it cost, not what it had crossed out.
      expect(JSON.stringify(phase)).not.toContain('excludedIds');
    }
    table.restart();
    const lobby = JSON.stringify(viewFor(table.state, 'host'));
    expect(lobby).not.toMatch(/"[AIJ]\d\d"/);
    expect(viewFor(table.state, 'host').phase).toEqual({
      kind: 'lobby',
      endedWithoutSolver: false,
    });
  });
});

describe('Forehead test seats', () => {
  it('gives a playing host a 25-card panel per bot that never exposes the host’s card', () => {
    const table = startTable({ humans: 1 });
    const { players } = table.match;
    const host = players[0]!;
    const view = playingView(viewFor(table.state, 'host'));
    expect(view.controlled.map((panel) => panel.seat)).toEqual([1, 2, 3]);
    const own = activePanel(panelOf(viewFor(table.state, 'host')));
    expect(own.candidateIds).toHaveLength(24);
    for (const entry of view.controlled) {
      const panel = activePanel(entry);
      const bot = players[panel.seat]!;
      expect(panel.candidateIds).toHaveLength(25);
      // The host's own 24 in the host's order plus the bot card the host already sees.
      expect(panel.candidateIds.filter((id) => id !== bot.answerId)).toEqual(host.candidateIds);
      expect(own.candidateIds.filter((id) => !panel.candidateIds.includes(id))).toEqual([]);
      expect(panel.others.map((other) => other.seat)).not.toContain(0);
      expect(panel.others).toHaveLength(2);
    }
    // Any two panels differ in the two bot cards alone, so no intersection singles a card out.
    const [first, second] = view.controlled.map((panel) => activePanel(panel).candidateIds);
    const shared = first!.filter((id) => second!.includes(id));
    expect(new Set(shared)).toEqual(new Set(host.candidateIds));
  });

  it('keeps the host view identical when the host’s answer is swapped', () => {
    const table = startTable({ humans: 2 });
    const swapped = swapAnswer(table.state, 0);
    expect(wireFor(swapped, 'host')).toBe(wireFor(table.state, 'host'));
  });

  it('keeps the host view identical whatever the test seats did with the host’s card', () => {
    const table = startTable({ humans: 2 });
    const hostCard = table.match.players[0]!.answerId;
    const [decoy] = table.distractorsOf(0);
    // One test seat guessed the host's card, the other crossed it out together with the card it
    // is swapped for, and the host crossed out its own.
    table.idleTo(2);
    table.ask(true);
    table.guess(hostCard);
    table.marks(3, [hostCard, decoy!]);
    table.marks(0, [hostCard]);
    table.ask(false);
    const swapped = swapAnswer(table.state, 0, decoy);
    expect(playingMatch(swapped).players[0]!.answerId).toBe(decoy);
    expect(wireFor(swapped, 'host')).toBe(wireFor(table.state, 'host'));
    // The swap is real: the other human does see it.
    expect(wireFor(swapped, 'u1')).not.toBe(wireFor(table.state, 'u1'));
  });

  it('keeps a solved bot’s panel shielded: the host’s card is still one of 25', () => {
    const table = startTable({ humans: 1 });
    table.idleTo(1);
    const [before] = playingView(viewFor(table.state, 'host')).controlled;
    table.turn({ asked: false, guess: 'right' });
    const [panel] = playingView(viewFor(table.state, 'host')).controlled;
    expect(panel).toEqual({
      ...activePanel(before),
      kind: 'solved',
      cardId: table.match.players[1]!.answerId,
    });
    expect(wireFor(swapAnswer(table.state, 0), 'host')).toBe(wireFor(table.state, 'host'));
  });

  it('counts the host’s own card as an ordinary miss for the bot, up to 24 misses', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.idleTo(1);
    const hostCard = table.match.players[0]!.answerId;
    table.ask(false);
    table.guess(hostCard);
    expect(table.match.players[1]!.wrongIds).toEqual([hostCard]);
    expect(playingView(viewFor(table.state, 'host')).board.seats[1]).toMatchObject({
      penalty: 1,
      ruledOutCount: 1,
    });
    for (let miss = 1; miss < 24; miss += 1) {
      table.idleTo(1);
      table.turn({ asked: false, guess: 'wrong' });
    }
    expect(table.match.players[1]!.wrongIds).toHaveLength(24);
    table.idleTo(1);
    table.turn({ asked: false, guess: 'right' });
    const panel = playingView(viewFor(table.state, 'host')).controlled[0]!;
    expect(panel).toMatchObject({ kind: 'solved', others: [] });
  });

  it('refuses the host’s card once more with the same reason as any locked card', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.idleTo(1);
    const hostCard = table.match.players[0]!.answerId;
    table.ask(false);
    table.guess(hostCard);
    table.idleTo(1);
    table.ask(false);
    table.session.expectReject(
      { type: 'forehead.turn.guess', ...table.scope(), cardId: hostCard },
      FOREHEAD_REASONS.card,
      'host',
      1,
    );
  });

  it('keeps the shield after the host solved', () => {
    const table = startTable({ humans: 1 });
    table.idleTo(0);
    table.turn({ asked: false, guess: 'right' });
    const { controlled } = playingView(viewFor(table.state, 'host'));
    expect(controlled).toHaveLength(3);
    for (const entry of controlled) {
      const panel = activePanel(entry);
      expect(panel.candidateIds).toHaveLength(25);
      expect(panel.others.map((other) => other.seat)).not.toContain(0);
    }
  });

  it('carries a test seat’s crossed-out cards to the host who controls it and to nobody else', () => {
    const table = startTable({ humans: 2 });
    const hostCard = table.match.players[0]!.answerId;
    const [card] = table.distractorsOf(2);
    table.marks(2, [hostCard, card!]);
    const host = viewFor(table.state, 'host');
    expect(playingView(host).controlled.map((panel) => [panel.seat, panel.excludedIds])).toEqual([
      [2, [hostCard, card]],
      [3, []],
    ]);
    // They are the test seat's notes, not the host's own.
    expect(panelOf(host).excludedIds).toEqual([]);
    const other = viewFor(table.state, 'u1');
    expect(playingView(other).controlled).toEqual([]);
    expect(panelOf(other).excludedIds).toEqual([]);
    expect(playingView(other).board.seats[2]).toMatchObject({ isBot: true, ruledOutCount: 2 });
  });

  it('gives a managing host each bot’s own 24 cards, its marks and all other identities', () => {
    const table = startTable({ humans: 2, isHostSeated: false });
    const { players } = table.match;
    const crossed = table.distractorsOf(3).slice(0, 2);
    table.marks(3, crossed);
    const view = playingView(viewFor(table.state, 'host'));
    expect(view.self).toEqual({ kind: 'spectator' });
    expect(view.controlled.map((panel) => activePanel(panel).candidateIds)).toEqual(
      players.slice(2).map((player) => player.candidateIds),
    );
    expect(view.controlled.map((panel) => panel.excludedIds)).toEqual([[], crossed]);
    expect(view.controlled[0]!.others.map((other) => other.seat)).toEqual([0, 1, 3]);
  });

  it('hands test seats to nobody but the host and takes a removed one back', () => {
    const table = startTable({ humans: 2 });
    for (const userId of ['u1', 'outsider']) {
      expect(playingView(viewFor(table.state, userId)).controlled).toEqual([]);
    }
    table.idleTo(2);
    table.session.expectReject(
      { type: 'forehead.turn.ask', ...table.scope(), asked: false },
      REASON_NOT_HOST,
      'u1',
      2,
    );
    table.remove(2, null);
    expect(playingView(viewFor(table.state, 'host')).controlled.map((panel) => panel.seat)).toEqual(
      [3],
    );
  });
});
