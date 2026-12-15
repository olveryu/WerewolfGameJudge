/** Stage model: roster grouping shared by the roster chip and sheet, and the stage shell guard. */
import { seatSource, seatViewModel } from '@/test-utils/roomSeat';

import type { RoomPlayerActionModel } from '../RoomPlayerActions';
import {
  assertRoomStageShellModel,
  countRoomStageRoster,
  groupRoomStageRoster,
  sectionRoomStageRoster,
  submissionStatusBadge,
} from '../RoomStage';

const EMPTY_STACK: RoomPlayerActionModel = {
  message: null,
  progress: null,
  actions: [],
  group: null,
};

describe('groupRoomStageRoster', () => {
  it('splits occupied seats into acting, pending and done in seat order', () => {
    const groups = groupRoomStageRoster(
      seatSource([
        seatViewModel(0, { statusBadge: { label: '已完成', tone: 'success' } }),
        seatViewModel(1, { player: null }),
        seatViewModel(2, { isBot: true, isSelf: false }),
        seatViewModel(3, { isSelf: true, statusBadge: { label: '上传中', tone: 'info' } }),
        seatViewModel(4, { statusBadge: { label: '已完成', tone: 'success' } }),
      ]),
      { actingSeat: null, pendingLabel: '作答中' },
    );

    expect(groups.acting).toEqual([]);
    expect(
      groups.pending.map((entry) => [entry.seat, entry.status?.label, entry.status?.tone]),
    ).toEqual([
      [2, '作答中', 'muted'],
      [3, '上传中', 'info'],
    ]);
    expect(groups.pending[0]).toMatchObject({ isBot: true, isSelf: false, displayName: '玩家3' });
    expect(groups.pending[1]).toMatchObject({ isBot: false, isSelf: true });
    expect(groups.done.map((entry) => entry.seat)).toEqual([0, 4]);
    expect(countRoomStageRoster(groups)).toEqual({ done: 2, total: 4 });
  });

  it('puts the acting seat first, without a status, even when it carries a success badge', () => {
    const groups = groupRoomStageRoster(
      seatSource([
        seatViewModel(0, { statusBadge: { label: '已猜中', tone: 'success' } }),
        seatViewModel(1, { statusBadge: { label: '画手中', tone: 'warning' } }),
      ]),
      { actingSeat: 1, pendingLabel: '猜词中' },
    );

    expect(groups.acting.map((entry) => [entry.seat, entry.status])).toEqual([[1, null]]);
    expect(groups.done.map((entry) => entry.seat)).toEqual([0]);
    expect(groups.pending).toEqual([]);
  });

  it('fails fast when the acting seat is empty', () => {
    expect(() =>
      groupRoomStageRoster(seatSource([seatViewModel(0), seatViewModel(1, { player: null })]), {
        actingSeat: 1,
        pendingLabel: '猜词中',
      }),
    ).toThrow('Stage roster acting seat 1 is not occupied');
  });
});

describe('sectionRoomStageRoster', () => {
  const source = seatSource([
    seatViewModel(0, { statusBadge: { label: '已提交', tone: 'success' } }),
    seatViewModel(1, { isBot: true }),
    seatViewModel(2, { player: null }),
    seatViewModel(3, { isBot: true, statusBadge: { label: '已提交', tone: 'success' } }),
    seatViewModel(4),
  ]);
  const groupTitles = { acting: '画手', pending: '等待', done: '已完成' };

  it('sections by progress in acting, pending, done order and skips empty groups', () => {
    const sections = sectionRoomStageRoster(source, {
      sections: { kind: 'progress', groupTitles, actingSeat: 4 },
      pendingLabel: '等待',
    });
    expect(sections.map((section) => [section.key, section.title, section.tone])).toEqual([
      ['acting', '画手', null],
      ['pending', '等待', null],
      ['done', '已完成', null],
    ]);
    expect(sections.map((section) => section.entries.map((entry) => entry.seat))).toEqual([
      [4],
      [1],
      [0, 3],
    ]);

    const withoutActing = sectionRoomStageRoster(source, {
      sections: { kind: 'progress', groupTitles, actingSeat: null },
      pendingLabel: '等待',
    });
    expect(withoutActing.map((section) => section.key)).toEqual(['pending', 'done']);
  });

  it('sections by team in seat order, each row keeping its own progress group', () => {
    const sections = sectionRoomStageRoster(source, {
      sections: {
        kind: 'teams',
        teams: [
          { key: 'blue', title: '蓝队', tone: 'teamA', seats: [3, 0, 2] },
          { key: 'purple', title: '紫队', tone: 'teamB', seats: [1, 4] },
        ],
      },
      pendingLabel: '参与中',
    });
    expect(
      sections.map((section) => ({
        key: section.key,
        title: section.title,
        tone: section.tone,
        rows: section.entries.map((entry) => [
          entry.seat,
          entry.group,
          entry.status === null ? null : entry.status.label,
        ]),
      })),
    ).toEqual([
      {
        key: 'blue',
        title: '蓝队',
        tone: 'teamA',
        rows: [
          [0, 'done', '已提交'],
          [3, 'done', '已提交'],
        ],
      },
      {
        key: 'purple',
        title: '紫队',
        tone: 'teamB',
        rows: [
          [1, 'pending', '参与中'],
          [4, 'pending', '参与中'],
        ],
      },
    ]);
  });

  it('fails fast on an occupied seat in no team or in two', () => {
    const teams = (purple: readonly number[]) =>
      ({
        kind: 'teams',
        teams: [
          { key: 'blue', title: '蓝队', tone: 'teamA', seats: [0, 1] },
          { key: 'purple', title: '紫队', tone: 'teamB', seats: purple },
        ],
      }) as const;
    expect(() =>
      sectionRoomStageRoster(source, { sections: teams([3]), pendingLabel: '参与中' }),
    ).toThrow('[FAIL-FAST] Stage roster seat 4 is in 0 teams');
    expect(() =>
      sectionRoomStageRoster(source, { sections: teams([1, 3, 4]), pendingLabel: '参与中' }),
    ).toThrow('[FAIL-FAST] Stage roster seat 1 is in 2 teams');
  });
});

describe('assertRoomStageShellModel', () => {
  const valid = {
    gameType: 'storyrelay',
    phase: 'writing',
    playerActions: EMPTY_STACK,
    isAudioPlaying: false,
    hostManagement: null,
  } as const;

  it('accepts an empty bottom model with host management that has no task', () => {
    expect(() => assertRoomStageShellModel(valid)).not.toThrow();
    expect(() =>
      assertRoomStageShellModel({ ...valid, hostManagement: { task: null, actions: [] } }),
    ).not.toThrow();
  });

  it('rejects bottom messages, progress and buttons', () => {
    expect(() =>
      assertRoomStageShellModel({ ...valid, playerActions: { ...EMPTY_STACK, message: '等待' } }),
    ).toThrow(
      'storyrelay room phase "writing": stage content cannot carry bottom actions, messages or progress',
    );
    expect(() =>
      assertRoomStageShellModel({
        ...valid,
        playerActions: { ...EMPTY_STACK, progress: { current: 1, total: 3, label: '' } },
      }),
    ).toThrow(
      'storyrelay room phase "writing": stage content cannot carry bottom actions, messages or progress',
    );
    expect(() =>
      assertRoomStageShellModel({
        ...valid,
        playerActions: {
          message: null,
          progress: null,
          group: null,
          actions: [
            {
              key: 'ready',
              label: '准备',
              audience: 'participant',
              category: 'player',
              standing: 'available',
              press: { kind: 'blocked', reason: null },
            },
          ],
        },
      }),
    ).toThrow(
      'storyrelay room phase "writing": stage content cannot carry bottom actions, messages or progress',
    );
  });

  it('rejects narration audio and a host task card', () => {
    expect(() => assertRoomStageShellModel({ ...valid, isAudioPlaying: true })).toThrow(
      'storyrelay room phase "writing": stage content cannot play narration audio',
    );
    expect(() =>
      assertRoomStageShellModel({
        ...valid,
        hostManagement: { task: { kind: 'message', text: '等待' }, actions: [] },
      }),
    ).toThrow('storyrelay room phase "writing": stage content cannot carry a host task card');
  });
});

describe('submissionStatusBadge', () => {
  const labels = { done: '已提交', pending: '作答中' } as const;

  it('reads success with the done label once handed in', () => {
    expect(submissionStatusBadge(labels, true)).toEqual({ label: '已提交', tone: 'success' });
  });

  it('reads muted with the pending label while still working', () => {
    expect(submissionStatusBadge(labels, false)).toEqual({ label: '作答中', tone: 'muted' });
  });

  it('keeps the roster grouping: muted seats are pending, success seats are done', () => {
    const groups = groupRoomStageRoster(
      seatSource([
        seatViewModel(0, { statusBadge: submissionStatusBadge(labels, false) }),
        seatViewModel(1, { statusBadge: submissionStatusBadge(labels, true) }),
      ]),
      { actingSeat: null, pendingLabel: '作答中' },
    );

    expect(groups.pending.map((entry) => [entry.seat, entry.status?.tone])).toEqual([[0, 'muted']]);
    expect(groups.done.map((entry) => entry.seat)).toEqual([1]);
  });
});
