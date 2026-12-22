/** Acceptance G1 and G2: what each viewer receives, read from the decoded wire view. */

import { describe, expect, it } from 'vitest';

import { REASON_NOT_HOST } from '../../../platform/protocol/reasons';
import { FOREHEAD_REASONS } from '../domain/decision';
import { projectForeheadStateForUser } from '../domain/visibility';
import { normalizeForeheadState } from '../state/normalize';
import type { ForeheadState } from '../state/types';
import type { ForeheadSeatPanel, ForeheadView } from '../state/view';
import { endedResult, playingMatch, startTable, viewFor } from './table';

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

/** Swaps one seat's answer with an unguessed distractor, fixing every other hand to match. */
function swapAnswer(state: ForeheadState, seat: number): ForeheadState {
  const match = playingMatch(state);
  const target = match.players[seat]!;
  const answers = match.players.map((player) => player.answerId);
  const nextAnswer = target.candidateIds.find(
    (id) => !answers.includes(id) && match.players.every((player) => !player.wrongIds.includes(id)),
  )!;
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
  it('shows a guessing seat its 24 cards, its wrong cards and the other identities only', () => {
    const table = startTable();
    table.passTo(1);
    const wrong = table.miss();
    const view = viewFor(table.state, 'u1');
    const panel = activePanel(panelOf(view));
    const { players } = table.match;
    expect(Object.keys(view).sort()).toEqual(
      ['config', 'gameSequence', 'gameType', 'hostUserId', 'phase', 'roomCode', 'roster'].sort(),
    );
    expect(panel).toEqual({
      kind: 'active',
      seat: 1,
      candidateIds: players[1]!.candidateIds,
      wrongIds: [wrong],
      others: [0, 2, 3].map((seat) => ({ seat, cardId: players[seat]!.answerId })),
    });
    expect(playingView(view).controlled).toEqual([]);
    // Everyone else learns the total, not the card.
    for (const userId of ['host', 'u2', 'outsider']) {
      const other = playingView(viewFor(table.state, userId));
      expect(other.board.seats[1]).toEqual({
        seat: 1,
        displayName: 'P1',
        isBot: false,
        status: 'active',
        isRemoved: false,
        // The turn itself and the wrong card.
        penalty: 2,
      });
      expect(JSON.stringify(other.self)).not.toContain('"wrongIds":["');
    }
  });

  it('cannot tell a guessing viewer their own card: swapping it leaves the view identical', () => {
    for (const humans of [4, 2]) {
      const table = startTable({ humans });
      table.passTo(0);
      table.miss();
      for (const seat of Array.from({ length: humans }, (_, index) => index)) {
        const swapped = swapAnswer(table.state, seat);
        expect(playingMatch(swapped).players[seat]!.answerId).not.toBe(
          table.match.players[seat]!.answerId,
        );
        const userId = table.seatUser(seat);
        expect(JSON.stringify(projectForeheadStateForUser(swapped, userId))).toBe(
          JSON.stringify(projectForeheadStateForUser(table.state, userId)),
        );
        // The swap is real: another guessing seat does see it.
        const other = table.seatUser(seat === 0 ? 1 : 0);
        expect(JSON.stringify(projectForeheadStateForUser(swapped, other))).not.toBe(
          JSON.stringify(projectForeheadStateForUser(table.state, other)),
        );
      }
    }
  });

  it('gives spectators and a host who only manages no card at all', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, isHostSeated: false });
    table.miss();
    for (const userId of ['host', 'outsider']) {
      const view = playingView(viewFor(table.state, userId));
      expect(view.self).toEqual({ kind: 'spectator' });
      expect(view.controlled).toEqual([]);
      expect(JSON.stringify(view)).not.toMatch(/"[AIJ]\d\d"/);
    }
  });

  it('reveals a solved seat its own card beside its cards and keeps a surrendered one hidden', () => {
    const table = startTable();
    table.passTo(1);
    const wrong = table.miss();
    table.passTo(1);
    table.solve();
    table.surrender(2);
    const { players } = table.match;
    expect(panelOf(viewFor(table.state, 'u1'))).toEqual({
      kind: 'solved',
      seat: 1,
      cardId: players[1]!.answerId,
      candidateIds: players[1]!.candidateIds,
      wrongIds: [wrong],
      others: [0, 2, 3].map((seat) => ({ seat, cardId: players[seat]!.answerId })),
    });
    expect(panelOf(viewFor(table.state, 'u2'))).toEqual({
      kind: 'surrendered',
      seat: 2,
      others: [0, 1, 3].map((seat) => ({ seat, cardId: players[seat]!.answerId })),
    });
    expect(JSON.stringify(viewFor(table.state, 'u2'))).not.toContain(players[2]!.answerId);
  });

  it('drops a removed player to public progress at once while the others keep the identity', () => {
    const table = startTable();
    table.passTo(1);
    table.miss();
    table.remove(1);
    const view = playingView(viewFor(table.state, 'u1'));
    expect(view.self).toEqual({ kind: 'removed' });
    expect(JSON.stringify(view)).not.toMatch(/"[AIJ]\d\d"/);
    expect(activePanel(panelOf(viewFor(table.state, 'u2'))).others).toContainEqual({
      seat: 1,
      cardId: table.match.players[1]!.answerId,
    });
    expect(view.board.seats[1]).toMatchObject({
      displayName: 'P1',
      status: 'exited',
      isRemoved: true,
      penalty: 2,
    });
  });

  it('opens every identity to everyone at the end and nothing of it in the next lobby', () => {
    const table = startTable({ config: { numberOfPlayers: 2 } });
    table.solve();
    table.solve();
    for (const userId of ['host', 'u1', 'outsider']) {
      expect(viewFor(table.state, userId).phase).toEqual({
        kind: 'ended',
        result: endedResult(table.state),
      });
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
    expect(JSON.stringify(projectForeheadStateForUser(swapped, 'host'))).toBe(
      JSON.stringify(projectForeheadStateForUser(table.state, 'host')),
    );
  });

  it('keeps a solved bot’s panel shielded: the host’s card is still one of 25', () => {
    const table = startTable({ humans: 1 });
    table.passTo(1);
    const [before] = playingView(viewFor(table.state, 'host')).controlled;
    table.solve();
    const [panel] = playingView(viewFor(table.state, 'host')).controlled;
    expect(panel).toEqual({
      ...activePanel(before),
      kind: 'solved',
      cardId: table.match.players[1]!.answerId,
    });
    expect(JSON.stringify(projectForeheadStateForUser(swapAnswer(table.state, 0), 'host'))).toBe(
      JSON.stringify(projectForeheadStateForUser(table.state, 'host')),
    );
  });

  it('counts the host’s own card as an ordinary miss for the bot, up to 24 misses', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.passTo(1);
    const hostCard = table.match.players[0]!.answerId;
    table.guess(hostCard);
    expect(table.match.players[1]!.wrongIds).toEqual([hostCard]);
    expect(playingView(viewFor(table.state, 'host')).board.seats[1]!.penalty).toBe(2);
    for (let miss = 1; miss < 24; miss += 1) {
      table.passTo(1);
      table.miss();
    }
    expect(table.match.players[1]!.wrongIds).toHaveLength(24);
    table.passTo(1);
    table.solve();
    const panel = playingView(viewFor(table.state, 'host')).controlled[0]!;
    expect(panel).toMatchObject({ kind: 'solved', others: [] });
  });

  it('refuses the host’s card once more with the same reason as any locked card', () => {
    const table = startTable({ config: { numberOfPlayers: 2 }, humans: 1 });
    table.passTo(1);
    const hostCard = table.match.players[0]!.answerId;
    table.guess(hostCard);
    table.passTo(1);
    table.session.expectReject(
      { type: 'forehead.turn.guess', ...table.scope(), cardId: hostCard },
      FOREHEAD_REASONS.card,
      'host',
      1,
    );
  });

  it('keeps the shield after the host surrendered or solved', () => {
    for (const action of ['surrender', 'solve'] as const) {
      const table = startTable({ humans: 1 });
      table.passTo(0);
      if (action === 'surrender') table.surrender(0);
      else table.solve();
      const { controlled } = playingView(viewFor(table.state, 'host'));
      expect(controlled).toHaveLength(3);
      for (const entry of controlled) {
        const panel = activePanel(entry);
        expect(panel.candidateIds).toHaveLength(25);
        expect(panel.others.map((other) => other.seat)).not.toContain(0);
      }
    }
  });

  it('gives a managing host each bot’s own 24 cards and all other identities', () => {
    const table = startTable({ humans: 2, isHostSeated: false });
    const view = playingView(viewFor(table.state, 'host'));
    expect(view.self).toEqual({ kind: 'spectator' });
    expect(view.controlled.map((panel) => activePanel(panel).candidateIds)).toEqual(
      table.match.players.slice(2).map((player) => player.candidateIds),
    );
    expect(view.controlled[0]!.others.map((other) => other.seat)).toEqual([0, 1, 3]);
  });

  it('hands test seats to nobody but the host and takes a removed one back', () => {
    const table = startTable({ humans: 2 });
    for (const userId of ['u1', 'outsider']) {
      expect(playingView(viewFor(table.state, userId)).controlled).toEqual([]);
    }
    table.passTo(2);
    table.session.expectReject(
      { type: 'forehead.turn.pass', ...table.scope() },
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
