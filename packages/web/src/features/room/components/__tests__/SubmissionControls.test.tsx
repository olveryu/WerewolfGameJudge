import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';

import { SubmissionControls } from '../SubmissionControls';

function Wrapper({ children }: { children: ReactNode }) {
  const group = useKeyGroup('房间');
  return <KeyGroupProvider group={group}>{children}</KeyGroupProvider>;
}

describe('SubmissionControls', () => {
  it('warns only while revising and locks both actions without duplicating the HUD timer', async () => {
    const props = {
      busy: false,
      editKey: { key: 'edit', label: '继续编辑', action: vi.fn().mockResolvedValue(true) },
      submitKey: { key: 'submit', label: '完成编辑', action: vi.fn() },
    };
    const { rerender } = render(
      <SubmissionControls {...props} editing={false} remainingSeconds={3} />,
      { wrapper: Wrapper },
    );
    expect(screen.queryByText('未提交的修改不会生效')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(props.editKey.action).toHaveBeenCalledOnce();
    rerender(<SubmissionControls {...props} editing remainingSeconds={3} />);
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByText('未提交的修改不会生效')).toBeInTheDocument();
    rerender(<SubmissionControls {...props} editing remainingSeconds={0} />);
    fireEvent.click(screen.getByRole('button', { name: '完成编辑' }));
    expect(props.submitKey.action).not.toHaveBeenCalled();
    rerender(<SubmissionControls {...props} editing={false} remainingSeconds={0} />);
    await waitFor(() => expect(screen.getByRole('button', { name: '继续编辑' })).toBeDisabled());
  });
});
