import { projectSecrethitlerStateForUser } from '@game-judge/game-engine/games/secrethitler/public';

import { viewerFor } from '@/test-utils/roomViewer';
import { buildSecrethitlerPhaseStates } from '@/test-utils/secrethitlerState';

import { secrethitlerReview } from '../secrethitlerReview';
import { toSecrethitlerReviewDocument } from '../toSecrethitlerReviewDocument';

const states = buildSecrethitlerPhaseStates();
const ended = states.get('ended');
if (ended === undefined || ended.phase.kind !== 'ended') throw new Error('Missing ended fixture');
const voteTotals = ended.history.governments.map(({ votes }) =>
  votes
    ? `${votes.filter((v) => v.vote === 'ja').length} : ${votes.filter((v) => v.vote === 'nein').length}`
    : '未揭晓',
);

describe('Secret Hitler public review', () => {
  it('reveals every identity and includes every public ballot, policy and executive action', () => {
    const document = toSecrethitlerReviewDocument({
      state: projectSecrethitlerStateForUser(ended, 'host'),
      roomCode: '1234',
    });
    const blocks = document.pages[0]?.blocks;
    expect(blocks).toBeDefined();
    expect(blocks?.slice(0, 3).map((block) => block.kind)).toEqual(['hero', 'stats', 'tracks']);
    expect(blocks?.at(-3)?.kind).toBe('configuration');
    expect(blocks?.at(-1)?.kind).toBe('roster');
    const roster = blocks?.find((block) => block.kind === 'roster');
    if (roster?.kind !== 'roster') throw new Error('Missing review roster');
    expect(roster.rows).toHaveLength(8);
    expect(roster.rows.some((row) => row.role === '希特勒')).toBe(true);
    expect(roster.rows.filter((row) => row.isOut)).toHaveLength(8 - ended.livingSeats.length);
    for (const row of roster.rows) {
      expect(row.status).toMatch(/^(获胜|落败)$/);
      expect(row.tag).toEqual(
        ended.livingSeats.includes(row.seat) ? undefined : { text: '已处决', tone: 'out' },
      );
    }
    const elections = blocks?.find((block) => block.kind === 'elections');
    expect(elections?.steps.map((step) => step.ballots?.map((vote) => vote.seat))).toEqual(
      ended.history.governments.map((record) => record.votes?.map((vote) => vote.seat)),
    );
    expect(elections?.steps.map((row) => [row.president, row.chancellor, row.counts])).toEqual(
      ended.history.governments.map((row, index) => [
        row.presidentSeat,
        row.chancellorSeat,
        voteTotals[index],
      ]),
    );
    expect(
      blocks?.find((block) => block.kind === 'policies')?.cards.map((card) => card.label),
    ).toEqual(
      ended.history.policies.map((record) =>
        record.policy === 'liberal' ? '自由派政策' : '法西斯政策',
      ),
    );
    expect(
      blocks?.find((block) => block.kind === 'powers')?.actions.map((row) => row.drawing),
    ).toEqual(['eye', 'ballot', 'target', 'target']);
    expect(JSON.stringify(document)).not.toContain('policyDeck');
    expect(JSON.stringify(document)).not.toContain('policyDiscard');
    expect(JSON.stringify(document)).not.toContain('lastInvestigation');
  });

  it('distinguishes a chaos policy from a government policy without changing order', () => {
    const state = projectSecrethitlerStateForUser(
      {
        ...ended,
        history: {
          ...ended.history,
          policies: [
            { policy: 'liberal', source: 'chaos' },
            { policy: 'fascist', source: 'government' },
          ],
        },
      },
      'host',
    );
    const cards = toSecrethitlerReviewDocument({ state, roomCode: '1234' }).pages[0]?.blocks.find(
      (block) => block.kind === 'policies',
    )?.cards;
    expect(cards).toMatchObject([
      { label: '自由派政策', source: '混乱' },
      { label: '法西斯政策', source: '政府' },
    ]);
    expect(cards?.[0]?.image).not.toBe(cards?.[1]?.image);
  });

  it('keeps secret election ballots private in the shareable review', () => {
    const secretEnded = {
      ...ended,
      config: { ...ended.config, voteMode: 'secret' as const },
    };
    const document = toSecrethitlerReviewDocument({
      state: projectSecrethitlerStateForUser(secretEnded, 'spectator'),
      roomCode: '1234',
    });
    const serialized = JSON.stringify(document);

    expect(document.pages[0]?.blocks.find((block) => block.kind === 'elections')).toMatchObject({
      mode: '暗投',
      steps: voteTotals.map((counts) => ({ counts })),
    });
    expect(serialized).not.toContain('"ballots"');
    expect(serialized).not.toContain('1号赞成');
    expect(serialized).not.toContain('1号反对');
  });

  it('rejects unfinished review construction and exposes no review to any viewer before the end', () => {
    for (const [phase, state] of states) {
      if (phase === 'ended') continue;
      expect(() =>
        toSecrethitlerReviewDocument({
          state: projectSecrethitlerStateForUser(state, 'host'),
          roomCode: '1234',
        }),
      ).toThrow('[FAIL-FAST]');
      for (const audience of ['host', 'seated', 'spectator'] as const) {
        const viewer = viewerFor(audience);
        expect(
          secrethitlerReview.resolve({
            state: projectSecrethitlerStateForUser(state, viewer.userId),
            viewer,
            roomCode: '1234',
          }),
        ).toEqual({ kind: 'notEnded' });
      }
    }
  });

  it.each(['host', 'seated', 'spectator'] as const)(
    'opens a shareable ended document for %s',
    (audience) => {
      const viewer = viewerFor(audience);
      const state = projectSecrethitlerStateForUser(ended, viewer.userId);
      expect(state.model.seats.every((seat) => seat.identity !== null)).toBe(true);
      expect(secrethitlerReview.resolve({ state, viewer, roomCode: '1234' })).toMatchObject({
        kind: 'available',
        sharing: { isAllowed: true },
        confirmation: null,
        document: { roundKey: `game-${ended.gameSequence}` },
      });
    },
  );
});
