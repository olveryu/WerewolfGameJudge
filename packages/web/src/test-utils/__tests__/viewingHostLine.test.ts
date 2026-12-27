import { describe, expect, it } from 'vitest';

import { viewedProgressReason } from '@/features/room/model/hostManagementActions';
import type { RoomHostAction } from '@/features/room/model/RoomAction';

import { expectHostLineFollowsBeginKey, type ViewingProgressPoint } from '../viewingHostLine';

function blockedBegin(viewed: number, total: number, noun = '身份') {
  return {
    key: 'begin',
    label: '开始游戏',
    icon: 'play-outline',
    category: 'host',
    press: { kind: 'blocked', reason: viewedProgressReason(viewed, total, noun) },
  } satisfies RoomHostAction;
}

const openBegin = {
  key: 'begin',
  label: '开始游戏',
  icon: 'play-outline',
  category: 'host',
  press: { kind: 'open', onPress: () => undefined },
} satisfies RoomHostAction;

function botMark(body: string) {
  return {
    key: 'mark-bots-viewed',
    label: '标记机器人已查看',
    icon: 'eye-outline',
    category: 'host',
    confirmation: { title: '标记机器人已查看？', body },
    press: { kind: 'open', onPress: () => undefined },
  } satisfies RoomHostAction;
}

const waiting = (noun = '身份'): ViewingProgressPoint => ({
  hostLine: '还差 1 人查看',
  begin: blockedBegin(1, 2, noun),
  botMark: undefined,
});

const open: ViewingProgressPoint = { hostLine: '全员已查看', begin: openBegin, botMark: undefined };

describe('expectHostLineFollowsBeginKey', () => {
  it('returns the noun the begin key counts once the walk is blocked and then open', () => {
    expect(
      expectHostLineFollowsBeginKey(
        [{ ...waiting('词卡'), botMark: botMark('将标记所有未查看词卡的机器人。') }, open],
        { botMark: 'shown' },
      ),
    ).toBe('词卡');
  });

  it('fails when the host line still waits after the begin key opens', () => {
    expect(() =>
      expectHostLineFollowsBeginKey([waiting(), { ...open, hostLine: '等待全员查看身份' }], {
        botMark: 'none',
      }),
    ).toThrow('point 1: begin key ready');
  });

  it('fails when the begin key is blocked by a reason other than a viewing count', () => {
    expect(() =>
      expectHostLineFollowsBeginKey(
        [
          {
            ...waiting(),
            begin: { ...openBegin, press: { kind: 'blocked', reason: '其他原因' } },
          },
          open,
        ],
        { botMark: 'none' },
      ),
    ).toThrow('point 0: begin key reason is not a viewing count');
  });

  it('fails when the host line differs from the blocked key it waits on', () => {
    expect(() =>
      expectHostLineFollowsBeginKey([{ ...waiting(), hostLine: '还差 2 人查看' }, open], {
        botMark: 'none',
      }),
    ).toThrow('point 0: begin key blocked by');
  });

  it('fails when no point has an open begin key', () => {
    expect(() => expectHostLineFollowsBeginKey([waiting()], { botMark: 'none' })).toThrow(
      'No progress point had an open begin key',
    );
  });

  it('fails when no point has a blocked begin key', () => {
    expect(() => expectHostLineFollowsBeginKey([open], { botMark: 'none' })).toThrow(
      'No progress point had a blocked begin key',
    );
  });

  it('fails when the bot mark body is not in the bot mark form', () => {
    expect(() =>
      expectHostLineFollowsBeginKey(
        [{ ...waiting(), botMark: botMark('将把所有未查看身份的机器人标记。') }, open],
        { botMark: 'shown' },
      ),
    ).toThrow('point 0: bot mark body does not name a viewed noun');
  });

  it('fails when the bot mark names another noun than the begin key', () => {
    expect(() =>
      expectHostLineFollowsBeginKey(
        [{ ...waiting(), botMark: botMark('将标记所有未查看角色的机器人。') }, open],
        { botMark: 'shown' },
      ),
    ).toThrow('point 0: bot mark body "');
  });

  it('fails when blocked points count different nouns', () => {
    expect(() =>
      expectHostLineFollowsBeginKey([waiting('身份'), waiting('角色'), open], { botMark: 'none' }),
    ).toThrow('point 1: begin key counts 角色, earlier points counted 身份');
  });

  it("fails when 'shown' expects a bot mark and no point carries one", () => {
    expect(() => expectHostLineFollowsBeginKey([waiting(), open], { botMark: 'shown' })).toThrow(
      'No progress point carried the bot mark',
    );
  });

  it("fails when 'none' expects no bot mark and a point carries one", () => {
    expect(() =>
      expectHostLineFollowsBeginKey(
        [waiting(), { ...open, botMark: botMark('将标记所有未查看身份的机器人。') }],
        { botMark: 'none' },
      ),
    ).toThrow('points carrying a bot mark');
  });
});
