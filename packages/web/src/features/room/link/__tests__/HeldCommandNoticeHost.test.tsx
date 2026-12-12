/**
 * HeldCommandNoticeHost: commands held for the link are told through one toast, only once the
 * wait outlasts the notice delay, and the toast leaves when nothing is held any more.
 */
import { act, render } from '@testing-library/react';

import { toast } from '@/components/AppToaster';
import { createHeldCommandsStore, NO_HELD_COMMANDS } from '@/platform/realtime/heldCommands';

import { HELD_COMMAND_NOTICE_DELAY_MS, HeldCommandNoticeHost } from '../HeldCommandNoticeHost';

const store = createHeldCommandsStore();

vi.mock('@/components/AppToaster', () => ({ toast: { info: vi.fn(), dismiss: vi.fn() } }));
vi.mock('@/contexts/ServiceContext', () => ({
  useServices: () => ({ heldRoomCommands: store }),
}));

const VIEWED = { commandId: 'cmd-1', label: '查看身份' };
const VOTE = { commandId: 'cmd-2', label: '投票' };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});

afterEach(() => {
  act(() => store.publish(NO_HELD_COMMANDS));
  vi.useRealTimers();
});

describe('HeldCommandNoticeHost', () => {
  it('names the held command once the wait outlasts the delay, and leaves when it is sent', () => {
    render(<HeldCommandNoticeHost />);
    act(() => store.publish([VIEWED]));
    act(() => {
      vi.advanceTimersByTime(HELD_COMMAND_NOTICE_DELAY_MS - 1);
    });
    expect(toast.info).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(toast.info).toHaveBeenCalledExactlyOnceWith('等待连接恢复', {
      id: 'room-command-held',
      description: '「查看身份」会在连上后自动提交',
      duration: Infinity,
    });
    expect(toast.dismiss).not.toHaveBeenCalled();

    act(() => store.publish(NO_HELD_COMMANDS));
    expect(toast.dismiss).toHaveBeenCalledExactlyOnceWith('room-command-held');
  });

  it('shows nothing for a wait that ends inside the delay', () => {
    render(<HeldCommandNoticeHost />);
    act(() => store.publish([VIEWED]));
    act(() => {
      vi.advanceTimersByTime(HELD_COMMAND_NOTICE_DELAY_MS - 1);
    });
    act(() => store.publish(NO_HELD_COMMANDS));
    act(() => {
      vi.advanceTimersByTime(HELD_COMMAND_NOTICE_DELAY_MS);
    });

    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.dismiss).not.toHaveBeenCalled();
  });

  it('updates the same toast when another command joins the wait', () => {
    render(<HeldCommandNoticeHost />);
    act(() => store.publish([VIEWED]));
    act(() => {
      vi.advanceTimersByTime(HELD_COMMAND_NOTICE_DELAY_MS);
    });
    act(() => store.publish([VIEWED, VOTE]));

    expect(toast.info).toHaveBeenLastCalledWith('等待连接恢复', {
      id: 'room-command-held',
      description: '「查看身份」等 2 个操作会在连上后自动提交',
      duration: Infinity,
    });
    expect(toast.dismiss).not.toHaveBeenCalled();
  });
});
