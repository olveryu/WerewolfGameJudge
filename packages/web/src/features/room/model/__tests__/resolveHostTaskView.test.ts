/**
 * Host task view contract: the task references sheet actions by key, the
 * view resolves them to the sheet's own handlers and availability, and
 * malformed tasks fail at assembly.
 */
import { hostMoveActions, TEST_ROOM_SCOPE } from '@/test-utils/hostTask';
import { roomKeyState } from '@/test-utils/keyGroup';
import { InvariantError } from '@/utils/invariantError';

import { hostActionTask, hostMovesTask } from '../hostManagementActions';
import { resolveHostTaskView } from '../resolveHostTaskView';
import type { RoomHostAction } from '../RoomAction';
import type { RoomHostManagementModel, RoomHostTask } from '../RoomHostManagement';

function enabled(key: string, onPress: () => void = vi.fn()): RoomHostAction {
  return {
    key,
    label: key,
    icon: 'play-outline',
    category: 'host',
    press: { kind: 'open', onPress },
  };
}

function disabled(key: string, disabledReason: string | null): RoomHostAction {
  return {
    key,
    label: key,
    icon: 'play-outline',
    category: 'host',
    press: { kind: 'blocked', reason: disabledReason },
  };
}

function model(
  task: RoomHostTask | null,
  actions: readonly RoomHostAction[],
): RoomHostManagementModel {
  return { task, actions };
}

const resolve = (hostModel: RoomHostManagementModel) =>
  resolveHostTaskView(hostModel, TEST_ROOM_SCOPE);

describe('resolveHostTaskView', () => {
  it('rejects a pending action missing from the sheet even without a task card', () => {
    expect(() => resolve({ ...model(null, []), pendingActionKeys: ['missing'] })).toThrow(
      'Host task references an action missing from the sheet',
    );
  });

  it('rejects inconsistent or duplicate pending declarations', () => {
    expect(() => resolve({ ...model(null, []), hasPendingDecision: true })).toThrow(
      'Host pending decisions require explicit pending action keys',
    );
    expect(() =>
      resolve({
        ...model(null, [enabled('start')]),
        pendingActionKeys: ['start', 'start'],
      }),
    ).toThrow('Host pending action keys must be unique');
  });
  it('returns null when nothing awaits the host', () => {
    expect(resolve(model(null, [enabled('start-game')]))).toBeNull();
  });

  it('resolves a one-move task to the sheet action, its own onPress and the awaited standing', () => {
    const onPress = vi.fn();
    const view = resolve(model(hostActionTask('start-game'), [enabled('start-game', onPress)]));
    if (view?.body.kind !== 'moves') throw new Error('expected moves');
    expect(view.body.moves).toHaveLength(1);
    expect(view.body.moves[0]?.standing).toBe('awaited');
    expect(roomKeyState(view.body.moves[0]?.action)).toEqual({ kind: 'ready', onPress });
    expect(view.steps).toBeNull();
    expect(view.note).toBeNull();
  });

  it('keeps the blocked action state on the task body', () => {
    const view = resolve(
      model(hostActionTask('start-game'), [disabled('start-game', '座位尚未坐满（还差 2 人）')]),
    );
    if (view?.body.kind !== 'moves') throw new Error('expected moves');
    expect(roomKeyState(view.body.moves[0]?.action)).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 2 人）',
    });
  });

  it('resolves moves to their actions in declaration order, each with its own standing', () => {
    const view = resolve(
      model(
        hostMovesTask([
          { actionKey: 'return-lobby', standing: 'available' },
          { actionKey: 'next-round', standing: 'awaited' },
        ]),
        [enabled('next-round'), enabled('return-lobby')],
      ),
    );
    if (view?.body.kind !== 'moves') throw new Error('expected moves');
    expect(hostMoveActions(view.body).map((action) => action.key)).toEqual([
      'return-lobby',
      'next-round',
    ]);
    expect(view.body.moves.map((move) => move.standing)).toEqual(['available', 'awaited']);
  });

  it('resolves a message with an optional escape action', () => {
    const view = resolve(
      model({ kind: 'message', text: '等待玩家', escapeActionKey: 'mark-bots-viewed' }, [
        enabled('mark-bots-viewed'),
      ]),
    );
    if (view?.body.kind !== 'message') throw new Error('expected message');
    expect(view.body.text).toBe('等待玩家');
    expect(view.body.escape?.key).toBe('mark-bots-viewed');
    const bare = resolve(model({ kind: 'message', text: '等待' }, []));
    if (bare?.body.kind !== 'message') throw new Error('expected message');
    expect(bare.body.escape).toBeNull();
  });

  it('binds completed and current steps to their sheet actions, leaves upcoming inert', () => {
    const info = vi.fn();
    const review = vi.fn();
    const view = resolve(
      model(
        {
          kind: 'moves',
          moves: [{ actionKey: 'night-review', standing: 'awaited' }],
          note: '记得分享',
          steps: [
            { key: 'a', label: '昨夜信息', state: 'complete', actionKey: 'last-night-info' },
            { key: 'b', label: '本局复盘', state: 'current', actionKey: 'night-review' },
            { key: 'c', label: '收尾', state: 'upcoming' },
          ],
        },
        [enabled('last-night-info', info), enabled('night-review', review)],
      ),
    );
    expect(view?.note).toBe('记得分享');
    expect(view?.steps?.map((step) => step.press)).toEqual([
      { kind: 'open', onPress: info },
      { kind: 'open', onPress: review },
      undefined,
    ]);
  });

  it('fails fast on a dangling reference, a repeated move, two awaited moves, two current steps, duplicate keys', () => {
    expect(() => resolve(model(hostActionTask('nope'), [enabled('start-game')]))).toThrow(
      'Host task references an action missing from the sheet',
    );
    const ruleOf = (hostModel: RoomHostManagementModel): unknown => {
      try {
        resolve(hostModel);
      } catch (error) {
        expect(error).toBeInstanceOf(InvariantError);
        return error;
      }
      throw new Error('expected an invariant error');
    };
    expect(
      ruleOf(
        model(
          hostMovesTask([
            { actionKey: 'start-game', standing: 'awaited' },
            { actionKey: 'start-game', standing: 'available' },
          ]),
          [enabled('start-game')],
        ),
      ),
    ).toMatchObject({ context: { rule: 'host-moves-duplicate-key' } });
    expect(
      ruleOf(
        model(
          hostMovesTask([
            { actionKey: 'a', standing: 'awaited' },
            { actionKey: 'b', standing: 'awaited' },
          ]),
          [enabled('a'), enabled('b')],
        ),
      ),
    ).toMatchObject({ context: { rule: 'host-moves-awaited' } });
    expect(() =>
      resolve(
        model(
          {
            kind: 'moves',
            moves: [{ actionKey: 'start-game', standing: 'awaited' }],
            steps: [
              { key: 'a', label: 'a', state: 'current' },
              { key: 'b', label: 'b', state: 'current' },
            ],
          },
          [enabled('start-game')],
        ),
      ),
    ).toThrow('more than one current step');
    expect(() => resolve(model(hostActionTask('x'), [enabled('x'), enabled('x')]))).toThrow(
      'Host management declares an action twice',
    );
  });
});

describe('resolveHostTaskView invariant context', () => {
  it('reports a broken reference with the room scope, the rule and the key', () => {
    const error = (() => {
      try {
        resolve(model(hostActionTask('nope'), [enabled('start-game')]));
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(InvariantError);
    expect(error).toMatchObject({
      context: {
        game: 'werewolf',
        phase: 'test',
        step: null,
        rule: 'host-task-missing-move',
        keys: ['nope'],
      },
    });
  });
});
