import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BoardInfoContent } from '../BoardInfoContent';
import { RoomGameSummary } from '../RoomGameSummary';

describe('RoomGameSummary', () => {
  it('places public settings after the role composition', () => {
    const { container } = render(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[
          { label: '投票方式', value: '公投' },
          { label: '否决上限', value: '5 次' },
        ]}
      >
        <BoardInfoContent
          sections={[
            {
              title: '角色',
              tone: 'god',
              items: [{ roleId: 'seer', displayName: '预言家', count: 1 }],
            },
          ]}
          onRolePress={vi.fn()}
          footer={null}
        />
      </RoomGameSummary>,
    );

    const content = container.querySelector('.room-game-summary-content');
    const roles = screen.getByRole('button', { name: '预言家' });
    const settings = screen.getByText('投票方式').closest('dl');
    expect(content?.firstElementChild).toContainElement(roles);
    expect(content?.lastElementChild).toBe(settings);
    expect(screen.getByText('否决上限')).toBeInTheDocument();
  });

  it('places the collapse control after the title and toggles from either control', async () => {
    const user = userEvent.setup();
    const onRolePress = vi.fn();
    const { container } = render(
      <RoomGameSummary title="测试游戏" playerCount={9} collapsed={false}>
        <BoardInfoContent
          sections={[
            {
              title: '神职',
              tone: 'god',
              items: [{ roleId: 'seer', displayName: '预言家', count: 1 }],
            },
          ]}
          onRolePress={onRolePress}
          footer={null}
        />
      </RoomGameSummary>,
    );

    const header = container.querySelector<HTMLElement>('.room-game-summary-row');
    expect(header).not.toBeNull();
    if (!header) throw new Error('Missing board header');
    expect(
      within(header)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['测试游戏（9人）', '收起']);

    await user.click(screen.getByRole('button', { name: '预言家' }));
    expect(onRolePress).toHaveBeenCalledWith('seer');
    expect(container.querySelector('.board-info-footer')).toBeNull();

    expect(screen.getByRole('button', { name: '预言家' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '收起配置' }));
    expect(screen.getByRole('button', { name: '展开配置' })).toHaveTextContent('展开');
    expect(screen.queryByRole('button', { name: '预言家' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '测试游戏（9人）' }));
    expect(screen.getByRole('button', { name: '收起配置' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: '预言家' })).toBeInTheDocument();
  });

  it('gives games without roles the same card and preserves manual collapse across phase defaults', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[{ label: '每轮时限', value: '60 秒' }]}
      />,
    );
    expect(screen.getByRole('term')).toHaveTextContent('每轮时限');
    expect(screen.getByRole('definition')).toHaveTextContent('60 秒');
    const title = screen.getByRole('button', { name: '测试游戏（6人）' });
    const panelId = title.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '收起配置' }));
    expect(screen.queryByRole('term')).not.toBeInTheDocument();
    rerender(
      <RoomGameSummary
        title="测试游戏"
        playerCount={6}
        settings={[{ label: '每轮时限', value: '60 秒' }]}
        collapsed
      />,
    );
    expect(screen.getByRole('button', { name: '展开配置' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await user.tab();
    await user.click(title);
    expect(screen.getByRole('definition')).toHaveTextContent('60 秒');
    expect(screen.getByRole('button', { name: '收起配置' })).toHaveAttribute(
      'aria-controls',
      panelId,
    );
  });

  it('does not offer an empty disclosure when a game has no public settings or roles', () => {
    render(<RoomGameSummary title="测试游戏" playerCount={6} />);
    expect(screen.getByRole('heading', { name: '测试游戏（6人）' })).toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('term')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /配置/ })).not.toBeInTheDocument();
  });
});
