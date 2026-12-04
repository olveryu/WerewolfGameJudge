/**
 * Host task view contract: the task references sheet actions by key, the
 * view resolves them to the sheet's own handlers and availability, and
 * malformed tasks fail at assembly.
 */
import { hostChoiceActions, TEST_ROOM_SCOPE } from '@/test-utils/hostTask';
import { InvariantError } from '@/utils/invariantError';

import { resolveHostTaskView } from '../resolveHostTaskView';
import type { RoomHostAction } from '../RoomAction';
import type { RoomHostManagementModel, RoomHostTask } from '../RoomHostManagement';

function enabled(key: string, onPress: () => void = vi.fn()): RoomHostAction {
  return {
    key,
    label: key,
    icon: 'play-outline',
    category: 'host',
    state: { kind: 'ready', onPress },
  };
}

function disabled(key: string, disabledReason: string | null): RoomHostAction {
  return {
    key,
    label: key,
    icon: 'play-outline',
    category: 'host',
    state: { kind: 'blocked', reason: disabledReason },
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

  it('resolves an action task to the sheet action and its own onPress', () => {
    const onPress = vi.fn();
    const view = resolve(
      model({ kind: 'action', actionKey: 'start-game' }, [enabled('start-game', onPress)]),
    );
    if (view?.body.kind !== 'action') throw new Error('expected action');
    expect(view.body.action.state).toEqual({ kind: 'ready', onPress });
    expect(view.steps).toBeNull();
    expect(view.note).toBeNull();
  });

  it('keeps the blocked action state on the task body', () => {
    const view = resolve(
      model({ kind: 'action', actionKey: 'start-game' }, [
        disabled('start-game', '座位尚未坐满（还差 2 人）'),
      ]),
    );
    if (view?.body.kind !== 'action') throw new Error('expected action');
    expect(view.body.action.state).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 2 人）',
    });
  });

  it('resolves a choice to its actions in order', () => {
    const view = resolve(
      model({ kind: 'choice', primaryKey: 'next-round', secondaryKeys: ['return-lobby'] }, [
        enabled('return-lobby'),
        enabled('next-round'),
      ]),
    );
    if (view?.body.kind !== 'choice') throw new Error('expected choice');
    expect(hostChoiceActions(view.body).map((action) => action.key)).toEqual([
      'next-round',
      'return-lobby',
    ]);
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
          kind: 'action',
          actionKey: 'night-review',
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
    expect(view?.steps?.map((step) => step.onPress)).toEqual([info, review, undefined]);
  });

  it('fails fast on a dangling reference, a repeated primary, two current steps, duplicate keys', () => {
    expect(() =>
      resolve(model({ kind: 'action', actionKey: 'nope' }, [enabled('start-game')])),
    ).toThrow('Host task references an action missing from the sheet');
    const repeated = model(
      { kind: 'choice', primaryKey: 'start-game', secondaryKeys: ['start-game'] },
      [enabled('start-game')],
    );
    let repeatedError: unknown = null;
    try {
      resolve(repeated);
    } catch (error) {
      repeatedError = error;
    }
    expect(repeatedError).toBeInstanceOf(InvariantError);
    expect(repeatedError).toMatchObject({ context: { rule: 'host-choice-duplicate-key' } });
    expect(() =>
      resolve(
        model(
          {
            kind: 'action',
            actionKey: 'start-game',
            steps: [
              { key: 'a', label: 'a', state: 'current' },
              { key: 'b', label: 'b', state: 'current' },
            ],
          },
          [enabled('start-game')],
        ),
      ),
    ).toThrow('more than one current step');
    expect(() =>
      resolve(model({ kind: 'action', actionKey: 'x' }, [enabled('x'), enabled('x')])),
    ).toThrow('Host management declares an action twice');
  });
});

describe('resolveHostTaskView invariant context', () => {
  it('reports a broken reference with the room scope, the rule and the key', () => {
    const error = (() => {
      try {
        resolve(model({ kind: 'action', actionKey: 'nope' }, [enabled('start-game')]));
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
        rule: 'host-task-missing-action',
        keys: ['nope'],
      },
    });
  });
});
