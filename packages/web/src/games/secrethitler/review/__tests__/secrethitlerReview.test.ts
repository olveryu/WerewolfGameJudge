import { projectSecrethitlerStateForUser } from '@game-judge/game-engine/games/secrethitler/public';

import { viewerFor } from '@/test-utils/roomViewer';
import { buildSecrethitlerPhaseStates } from '@/test-utils/secrethitlerState';

import { secrethitlerReview } from '../secrethitlerReview';
import { toSecrethitlerReviewDocument } from '../toSecrethitlerReviewDocument';

const states = buildSecrethitlerPhaseStates();
const ended = states.get('ended');
if (ended === undefined || ended.phase.kind !== 'ended') throw new Error('Missing ended fixture');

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
    const timelines = blocks?.filter((block) => block.kind === 'timeline');
    expect(timelines?.[0]?.steps.map((step) => step.ballots?.map((vote) => vote.seat))).toEqual(
      ended.history.governments.map((record) => record.votes?.map((vote) => vote.seat)),
    );
    expect(timelines?.map((block) => block.steps.length)).toEqual([
      ended.history.governments.length,
      ended.history.policies.length,
      ended.history.actions.length,
    ]);
    expect(JSON.stringify(document)).not.toContain('policyDeck');
    expect(JSON.stringify(document)).not.toContain('policyDiscard');
    expect(JSON.stringify(document)).not.toContain('lastInvestigation');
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

    expect(serialized).toContain('暗投：赞成');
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
