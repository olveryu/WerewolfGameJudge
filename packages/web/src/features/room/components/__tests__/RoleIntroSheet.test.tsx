/** RoleIntroSheet: the one role introduction, with the game's footer and the encyclopedia slots. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TESTIDS } from '@/testids';

import { RoleIntroSheet } from '../RoleIntroSheet';

const ROLE = {
  id: 'seer',
  name: '预言家',
  alignment: 'god',
  portrait: null,
  description: [{ label: '主动技能', content: '每晚查验一人' }],
} as const;

describe('RoleIntroSheet', () => {
  it('shows the card with the game footer and closes from its corner key', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <RoleIntroSheet
        open
        role={ROLE}
        onClose={onClose}
        footer={<button type="button">加入板子</button>}
      />,
    );
    expect(screen.getByTestId(TESTIDS.roleCardName)).toHaveTextContent('预言家');
    expect(screen.getByRole('button', { name: '加入板子' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '知道了' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭预言家介绍' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('draws the encyclopedia subtitle and tag slots on the card', () => {
    render(
      <RoleIntroSheet
        open
        role={ROLE}
        onClose={vi.fn()}
        subtitle="Seer"
        tags={<span data-testid="tags">查验</span>}
      />,
    );
    const card = screen.getByTestId(TESTIDS.roleCardModal);
    expect(card).toHaveTextContent('Seer');
    expect(screen.getByTestId('tags')).toHaveTextContent('查验');
  });
});
