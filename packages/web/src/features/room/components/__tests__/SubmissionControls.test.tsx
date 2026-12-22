import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';

import { SubmissionControls } from '../SubmissionControls';

function Wrapper({ children }: { children: ReactNode }) {
  const group = useKeyGroup('房间');
  return <KeyGroupProvider group={group}>{children}</KeyGroupProvider>;
}

describe('SubmissionControls', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the original deadline across editing and blocks changes while settlement is pending', () => {
    vi.useFakeTimers();
    const props = {
      busy: false,
      onEdit: vi.fn(),
      submitKey: { key: 'submit', label: '完成编辑', action: vi.fn() },
    };
    const { rerender } = render(
      <SubmissionControls {...props} editing={false} deadlineAt={null} />,
      { wrapper: Wrapper },
    );
    expect(screen.queryByRole('timer')).toBeNull();
    const deadlineAt = Date.now() + 5000;
    rerender(<SubmissionControls {...props} editing={false} deadlineAt={deadlineAt} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(props.onEdit).toHaveBeenCalledOnce();
    rerender(<SubmissionControls {...props} editing deadlineAt={deadlineAt} />);
    expect(screen.getByRole('timer').textContent).toBe('3 秒后结算，未提交的修改不会生效');
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    fireEvent.click(screen.getByRole('button', { name: '完成编辑' }));
    expect(props.submitKey.action).not.toHaveBeenCalled();
    expect(screen.getByRole('timer').textContent).toBe('等待结算');
  });
});
