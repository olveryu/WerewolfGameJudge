/**
 * avalonReview: nothing to review until the game ends; then every reader
 * — host, seated player, spectator — gets the same public document,
 * shareable, with no confirmation. States come from the real engine.
 */

import { projectAvalonStateForUser } from '@game-judge/game-engine/games/avalon/public';

import type { RoomViewer } from '@/features/room/model/RoomViewer';
import { assertReviewDocument } from '@/features/room/review/assertReviewDocument';
import {
  avalonTestSeatUser,
  buildAvalonTestState,
  playAvalonTestGame,
} from '@/test-utils/avalonState';

import { avalonReview } from '../avalonReview';

const HOST: RoomViewer = { userId: avalonTestSeatUser(0), isHost: true, seat: 0 };
const SEATED: RoomViewer = { userId: avalonTestSeatUser(2), isHost: false, seat: 2 };
const SPECTATOR: RoomViewer = { userId: 'watcher', isHost: false, seat: null };
const VIEWERS = [HOST, SEATED, SPECTATOR] as const;

describe('avalonReview', () => {
  it('has nothing to review before the game ends', () => {
    expect(
      avalonReview.resolve({
        state: projectAvalonStateForUser(buildAvalonTestState(), HOST.userId),
        viewer: HOST,
        roomCode: 'ABCD',
      }),
    ).toEqual({ kind: 'notEnded' });
    const running = playAvalonTestGame(2);
    expect(running.phase.kind).toBe('nominate');
    for (const viewer of VIEWERS) {
      expect(
        avalonReview.resolve({
          state: projectAvalonStateForUser(running, viewer.userId),
          viewer,
          roomCode: 'ABCD',
        }),
      ).toEqual({
        kind: 'notEnded',
      });
    }
  });

  it('gives every reader the same shareable review of the ended game, unconfirmed', () => {
    const ended = playAvalonTestGame(3);
    expect(ended.phase).toMatchObject({ kind: 'ended', winner: 'evil', reason: 'threeFail' });

    const portrait = {
      seat: 2,
      userId: avalonTestSeatUser(2),
      profile: { displayName: 'P2', avatarUrl: 'https://example.test/portrait.png' },
    };
    const state = { ...ended, roster: { ...ended.roster, 2: portrait } };
    const [first, ...others] = VIEWERS.map((viewer) =>
      avalonReview.resolve({
        state: projectAvalonStateForUser(state, viewer.userId),
        viewer,
        roomCode: 'ABCD',
      }),
    );
    if (first?.kind !== 'available') throw new Error('expected an available review');
    for (const other of others) expect(other).toEqual(first);
    expect(first.sharing).toEqual({ isAllowed: true });
    expect(first.confirmation).toBeNull();

    const { document } = first;
    expect(() => assertReviewDocument(document)).not.toThrow();
    // The room's first game: the engine counted the deal to 1.
    expect(document).toMatchObject({
      presentation: 'journal',
      roundKey: 'game-1',
      kicker: '阿瓦隆 · 第 1 局',
      fileStem: 'avalon-ABCD-1',
    });
    const blocks = document.pages[0]?.blocks ?? [];
    expect(blocks[0]).toMatchObject({ kind: 'section', title: '本局配置' });
    expect(blocks[3]).toMatchObject({
      kind: 'hero',
      headline: [{ kind: 'text', text: '坏人获胜' }],
      tone: 'evil',
      byline: '三个任务失败',
    });
    expect(blocks[4]).toMatchObject({
      kind: 'stats',
      items: [
        { label: '任务成功', value: '0' },
        { label: '任务失败', value: '3' },
        { label: '提案否决', value: '0' },
      ],
    });
    const roster = blocks.find((block) => block.kind === 'roster');
    if (roster?.kind !== 'roster') throw new Error('expected the identity roster');
    expect(roster.rows.map((row) => row.name)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4']);
    expect(roster.rows.map((row) => row.avatar)).toEqual(
      [0, 1, 2, 3, 4].map((seat) => ({
        seed: avalonTestSeatUser(seat),
        url: seat === 2 ? portrait.profile.avatarUrl : null,
      })),
    );
    const groups = blocks.find((block) => block.kind === 'groups');
    if (groups?.kind !== 'groups') throw new Error('expected the quest groups');
    expect(groups.groups.map((group) => [group.title, group.tag])).toEqual([
      ['任务一', { text: '任务失败', tone: 'evil' }],
      ['任务二', { text: '任务失败', tone: 'evil' }],
      ['任务三', { text: '任务失败', tone: 'evil' }],
    ]);
  });
});
